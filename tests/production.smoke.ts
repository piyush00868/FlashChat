import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { WebSocket } from 'ws'
import { keysFor, randomId } from '../client/crypto.js'
import { fromServer } from '../shared/protocol.js'

const port = '4079'
const url = 'http://127.0.0.1:' + port
const origin = 'https://flashchat.example'
const headers = { 'x-forwarded-proto': 'https', host: 'flashchat.example' }
const wsURL = url.replace('http', 'ws') + '/ws'
async function start() {
  // Windows terminates a process on kill('SIGTERM'). Dispatch the same Node event via IPC.
  const child = spawn(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `
  await import('./dist/server/main.js')
  process.once('message',()=>{ process.disconnect();process.emit('SIGTERM') })
 `,
    ],
    {
      env: {
        ...process.env,
        PORT: port,
        NODE_ENV: 'production',
        RENDER_EXTERNAL_URL: origin,
        ALLOWED_ORIGINS: 'https://other.example',
      },
      stdio: ['ignore', 'pipe', 'inherit', 'ipc'],
    },
  )
  await once(child.stdout!, 'data')
  return child
}
async function stop(child: ChildProcess) {
  const end = once(child, 'exit')
  if (process.platform === 'win32') child.send('stop')
  else child.kill('SIGTERM')
  assert.equal((await end)[0], 0)
}
test(
  'A12 compiled production listener, trusted TLS proxy, drain and restart',
  { timeout: 20000 },
  async (t) => {
    let child = await start()
    t.after(() => {
      if (child.exitCode === null) child.kill()
    })
    assert.equal((await fetch(url + '/healthz')).status, 200)
    assert.equal((await fetch(url)).status, 403)
    const page = await fetch(url, { headers })
    assert.equal(page.status, 200)
    assert.equal(page.headers.get('referrer-policy'), 'no-referrer')
    assert.ok(page.headers.get('content-security-policy')?.includes('wss://other.example/ws'))
    const asset = (await page.text()).match(/src="(\/assets\/[^"]+js)"/)?.[1]
    assert.ok(asset)
    assert.ok(
      (await fetch(url + asset, { headers })).headers.get('cache-control')?.includes('immutable'),
    )
    await assert.rejects(
      once(new WebSocket(wsURL, { origin, headers: { host: headers.host } }), 'open'),
      /403/,
    )
    await assert.rejects(
      once(new WebSocket(wsURL, { origin: 'http://localhost:' + port, headers }), 'open'),
      /403/,
    )
    const { salt, proof } = await keysFor(randomId(), randomId())
    const ws = new WebSocket(wsURL, { origin, headers })
    await once(ws, 'open')
    const events: string[] = []
    ws.on('message', (raw) => events.push(fromServer(raw.toString())!.t))
    ws.send(
      JSON.stringify({
        v: 2,
        t: 'create',
        capacity: 2,
        title: 'Production',
        name: 'Owner',
        salt,
        proof,
      }),
    )
    const welcome = fromServer(String((await once(ws, 'message'))[0]))
    assert.ok(welcome?.t === 'welcome')
    const room = welcome.room
    const closed = once(ws, 'close')
    await stop(child)
    assert.equal((await closed)[0], 1001)
    assert.deepEqual(events, ['welcome', 'ready', 'ended'])
    child = await start()
    const retry = new WebSocket(wsURL, { origin, headers })
    await once(retry, 'open')
    retry.send(JSON.stringify({ v: 2, t: 'join', name: 'Guest', room, proof }))
    const e = fromServer(String((await once(retry, 'message'))[0]))
    assert.ok(e?.t === 'error' && e.reason === 'invalid')
    await stop(child)
  },
)
