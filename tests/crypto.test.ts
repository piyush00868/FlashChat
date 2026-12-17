import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomId, keysFor } from '../client/crypto.js'
import { fromClient, fromServer, id } from '../shared/protocol.js'
import { validName, validText, validTitle, validPassword } from '../shared/limits.js'

test('canonical IDs, exact frames and input limits', () => {
  const value = randomId()
  assert.ok(id(value) && !id(value + '=') && !id(value.slice(0, -1) + 'B'))
  assert.ok(validTitle('🍵'.repeat(40)) && !validTitle('x'.repeat(41)) && !validTitle('   '))
  assert.ok(validPassword('12345678') && !validPassword('short') && !validPassword(' '.repeat(20)))
  assert.ok(
    validName('🪐'.repeat(24)) &&
      !validName('🪐'.repeat(25)) &&
      !validName('x\ry') &&
      !validName('  '),
  )
  assert.ok(validText('🪐'.repeat(2000)) && !validText('🪐'.repeat(2001)) && !validText(' \n'))
  assert.equal(fromClient('{"v":2,"t":"leave","extra":true}'), null)
  assert.equal(fromServer('{"v":1,"t":"ready"}'), null)
})
test('late readers decrypt, separated keys and authenticated fields fail closed', async () => {
  const salt = randomId(),
    password = randomId(),
    room = randomId()
  const first = await keysFor(salt, password)
  const second = await keysFor(salt, password)
  const wrong = await keysFor(salt, randomId())
  assert.ok(first.proof === second.proof && first.proof !== wrong.proof)
  assert.ok(first.proof !== (await keysFor(randomId(), password)).proof)
  const keys = first.session(room),
    reader = second.session(room),
    other = wrong.session(room)
  const sender = randomId(),
    name = 'Synthetic',
    write = await keys.writer(sender, name),
    text = randomId()
  const sealed = await write(text, randomId())
  const packet = { ...sealed, sender, name, time: 123, seq: 1 }
  assert.ok(!JSON.stringify([first, packet]).includes(password))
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
  await assert.rejects(first.session(randomId()).open(packet))
  assert.equal((await write(text, randomId())).counter, 2)
})
