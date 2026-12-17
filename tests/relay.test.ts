import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test, type TestContext } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { WebSocket } from 'ws'
import { createApp, settings } from '../server/http.js'
import { keysFor, randomId, type Keys } from '../client/crypto.js'
import { fromServer, type ServerEvent } from '../shared/protocol.js'
import type { Kind } from '../shared/limits.js'

async function fixture(t: TestContext) {
  const config = settings({ PORT: '3210' })
  const app = createApp(config, (_, res) => res.end())
  app.http.listen(0, '127.0.0.1')
  await once(app.http, 'listening')
  const addr = app.http.address()
  if (!addr || typeof addr === 'string') throw Error()
  const root = 'http://127.0.0.1:' + addr.port
  const origin = 'http://127.0.0.1:3210'
  const url = root.replace('http', 'ws') + '/ws'
  t.after(() => app.close())
  async function connect(autoPong = true) {
    const ws = new WebSocket(url, { origin, autoPong, headers: { host: '127.0.0.1:3210' } })
    const queue: ServerEvent[] = []
    ws.on('message', (data) => {
      const event = fromServer(data.toString())
      assert.ok(event)
      queue.push(event)
    })
    await once(ws, 'open')
    async function next<T extends ServerEvent['t']>(type: T) {
      for (let i = 0; i < 500; i++) {
        const pos = queue.findIndex((e) => e.t === type)
        if (pos >= 0) return queue.splice(pos, 1)[0] as Extract<ServerEvent, { t: T }>
        await delay(5)
      }
      throw Error('Missing ' + type)
    }
    function send(e: object) {
      ws.send(JSON.stringify({ v: 1, ...e }))
    }
    function admit(keys: Keys, name: string, kind?: Kind) {
      send({ t: kind ? 'create' : 'join', name, kind, room: keys.room, proof: keys.proof })
    }
    return { ws, send, next, queue, admit }
  }
  async function join(keys: Keys, name: string, kind?: Kind) {
    const c = await connect()
    c.admit(keys, name, kind)
    const first = await c.next('welcome')
    await c.next('ready')
    return { ...c, first }
  }
  return { ...app, root, connect, join, url, origin }
}

test(
  'A05 missed ping removes the last socket after its response deadline',
  { timeout: 35000 },
  async (t) => {
    const f = await fixture(t)
    const c = await f.connect(false)
    c.admit(await keysFor(randomId()), 'Solo', 'group')
    await c.next('welcome')
    await once(c.ws, 'ping')
    assert.equal(f.relay.rooms.size, 1)
    await once(c.ws, 'close')
    assert.equal(f.relay.rooms.size, 0)
  },
)

for (const kind of ['pair', 'group'] as const)
  test('A01–02 final ' + kind + ' seat is atomic and private', async (t) => {
    const f = await fixture(t),
      keys = await keysFor(randomId())
    const host = await f.join(keys, 'Straße', kind)
    const other = await f.connect()
    other.admit(keys, 'STRASSE')
    assert.equal((await other.next('error')).reason, 'taken')
    const write = await keys.writer(host.first.self, 'Straße')
    host.send({ t: 'send', ...(await write(randomId(), randomId())) })
    await host.next('message')
    const capacity = kind === 'group' ? 10 : 2
    for (let i = 1; i < capacity - 1; i++) await f.join(keys, 'user' + i)
    const racers = await Promise.all([f.connect(), f.connect(), f.connect()])
    racers.forEach((c, i) => c.admit(keys, 'final' + i))
    await Promise.all(
      racers.map(async (c) => {
        for (let i = 0; i < 500 && !c.queue.length; i++) await delay(5)
        assert.ok(c.queue.length)
        if (c.queue[0].t === 'welcome') assert.equal(c.queue[0].members.length, capacity)
        else {
          assert.equal(c.queue[0].t, 'error')
          assert.equal(c.queue.length, 1)
        }
      }),
    )
    assert.equal(racers.filter((c) => c.queue[0].t === 'welcome').length, 1)
    assert.equal(f.relay.rooms.get(keys.room)?.users.size, capacity)
  })
test('A03, A07 ordered encrypted ring and live boundary', async (t) => {
  const f = await fixture(t),
    code = randomId(),
    keys = await keysFor(code)
  const host = await f.join(keys, 'Host', 'group'),
    write = await keys.writer(host.first.self, 'Host')
  const prefix = randomId()
  let last
  for (let i = 1; i <= 105; i++) {
    last = await write(prefix + i, randomId())
    host.send({ t: 'send', ...last })
    assert.equal((await host.next('message')).packet.seq, i)
    if (i % 8 === 0) await delay(1000)
  }
  const room = f.relay.rooms.get(keys.room)!
  const data = JSON.stringify(room)
  assert.ok(!data.includes(prefix) && !data.includes(code))
  assert.equal(room.history.ordered().length, 100)
  host.send({ t: 'send', ...last })
  assert.equal((await host.next('failed')).reason, 'replay')
  const reader = await f.connect()
  reader.admit(keys, 'Reader')
  await host.next('roster')
  host.send({ t: 'send', ...(await write(prefix + '106', randomId())) })
  assert.equal((await reader.next('welcome')).through, 105)
  for (let i = 6; i <= 106; i++) {
    const p = (await reader.next('message')).packet
    assert.equal(p.seq, i)
    assert.ok((await keys.open(p)) === prefix + i)
  }
  assert.equal(reader.queue.length, 1)
  assert.equal(reader.queue[0].t, 'ready')
})
test('A04–05 isolation, host transfer, lock and instant eviction', async (t) => {
  const f = await fixture(t)
  for (const kind of ['pair', 'group'] as const) {
    const keys = await keysFor(randomId())
    const a = await f.join(keys, 'one', kind),
      b = await f.join(keys, 'two')
    const unrelated = await f.join(await keysFor(randomId()), 'separate', 'group')
    await a.next('roster')
    b.send({ t: 'lock', locked: true })
    assert.equal((await b.next('error')).reason, 'denied')
    if (kind === 'group') {
      a.send({ t: 'lock', locked: true })
      await b.next('roster')
    }
    a.send({ t: 'leave' })
    const changed = await b.next('roster')
    assert.ok(changed.locked && changed.host === b.first.self)
    const c = await f.connect()
    c.admit(keys, 'three')
    assert.equal((await c.next('error')).reason, 'locked')
    b.send({ t: 'lock', locked: false })
    assert.ok(!(await b.next('roster')).locked)
    const d = await f.join(keys, 'three')
    await b.next('roster')
    d.ws.terminate()
    await b.next('roster')
    b.send({ t: 'leave' })
    await once(b.ws, 'close')
    assert.ok(!f.relay.rooms.has(keys.room))
    assert.equal(unrelated.queue.length, 0)
    const retry = await f.connect()
    retry.admit(keys, 'four')
    assert.equal((await retry.next('error')).reason, 'invalid')
  }
})
test('A09 origin, authorization, malformed and oversized frames, flood and health', async (t) => {
  const f = await fixture(t)
  await assert.rejects(once(new WebSocket(f.url, { origin: 'https://evil.example' }), 'open'), /403/)
  const keys = await keysFor(randomId()),
    host = await f.join(keys, 'Host', 'group')
  const c = await f.connect()
  c.send({ t: 'typing', active: true })
  assert.equal((await c.next('error')).reason, 'denied')
  c.admit({ ...keys, proof: (await keysFor(randomId())).proof }, 'user')
  assert.equal((await c.next('error')).reason, 'invalid')
  for (const payload of ['bad json', 'x'.repeat(16385), Buffer.from('binary')]) {
    const m = await f.connect()
    m.ws.send(payload)
    const [code] = await once(m.ws, 'close')
    assert.ok([1008, 1009].includes(code))
  }
  const flood = await f.connect()
  for (let i = 0; i < 100; i++) flood.send({ t: 'typing', active: true })
  assert.equal((await once(flood.ws, 'close'))[0], 1008)
  host.send({ t: 'lock', locked: true })
  assert.ok((await host.next('roster')).locked)
  assert.equal((await fetch(f.root + '/healthz')).status, 200)
  f.drain()
  assert.equal(f.relay.rooms.size, 0)
  await host.next('ended')
  assert.equal((await fetch(f.root + '/healthz')).status, 503)
})
