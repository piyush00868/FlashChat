import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomId, keysFor, readCode } from '../client/crypto.js'
import { fromClient, fromServer } from '../shared/protocol.js'
import { validName, validText } from '../shared/limits.js'

test('canonical invite only, same-origin link parsing, exact shapes and character limits', () => {
  const code = randomId(),
    origin = 'https://example.test'
  assert.equal(code.length, 22)
  assert.ok(readCode(' ' + origin + '/#' + code + ' ', origin) === code)
  for (const value of [code + '=', code.slice(0, -1) + 'B', origin + '.other/#' + code, 'x'])
    assert.equal(readCode(value, origin), null)
  assert.ok(
    validName('🪐'.repeat(24)) &&
      !validName('🪐'.repeat(25)) &&
      !validName('x\ry') &&
      !validName('  '),
  )
  assert.ok(validText('🪐'.repeat(2000)) && !validText('🪐'.repeat(2001)) && !validText(' \n'))
  assert.equal(fromClient('{"v":1,"t":"leave","extra":true}'), null)
  assert.equal(fromServer('{"v":2,"t":"ready"}'), null)
})
test('late readers decrypt, separated keys and authenticated fields fail closed', async () => {
  const invite = randomId(),
    keys = await keysFor(invite),
    reader = await keysFor(invite),
    other = await keysFor(randomId())
  const sender = randomId(),
    name = 'Synthetic',
    write = await keys.writer(sender, name),
    text = randomId()
  const sealed = await write(text, randomId())
  const packet = { ...sealed, sender, name, time: 123, seq: 1 }
  assert.ok(keys.room !== keys.proof && !JSON.stringify([keys, packet]).includes(invite))
  assert.ok((await reader.open(packet)) === text && !JSON.stringify(packet).includes(text))
  for (const change of [
    { sender: randomId() },
    { name: 'Other' },
    { counter: 2 },
    { id: randomId() },
    { body: (sealed.body[0] === 'z' ? 'A' : 'z') + sealed.body.slice(1) },
  ]) {
    await assert.rejects(reader.open({ ...packet, ...change }))
  }
  await assert.rejects(other.open(packet))
  assert.equal((await write(text, randomId())).counter, 2)
})
