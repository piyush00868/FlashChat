import { id, type Envelope, type Packet } from '../shared/protocol.js'
import { validText } from '../shared/limits.js'

const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
const decode = (text: string) =>
  Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
const utf8 = new TextEncoder()
export const randomId = () => encode(crypto.getRandomValues(new Uint8Array(16)))
export function readCode(text: string, origin: string) {
  const trimmed = text.trim()
  const fragment = trimmed.startsWith(origin + '/#') ? trimmed.slice(origin.length + 2) : trimmed
  return id(fragment) ? fragment : null
}

export async function keysFor(code: string) {
  if (!id(code)) throw Error('Invalid code')
  const root = await crypto.subtle.importKey('raw', decode(code), 'HKDF', false, [
    'deriveBits',
    'deriveKey',
  ])
  const context = (label: string) => ({
    name: 'HKDF',
    hash: 'SHA-256',
    salt: utf8.encode('FlashChat/v1'),
    info: utf8.encode(label),
  })
  const derive = async (label: string) =>
    encode(new Uint8Array(await crypto.subtle.deriveBits(context(label), root, 256)))
  const [room, proof] = await Promise.all([derive('lookup'), derive('admission')])
  // A reconnect gets a fresh sender ID, hence a fresh traffic key and counter space.
  const senderKey = (sender: string) =>
    crypto.subtle.deriveKey(
      context('messages/' + sender),
      root,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt'],
    )
  function params(sender: string, name: string, message: string, counter: number) {
    const iv = new Uint8Array(12)
    // Bind a client-random prefix as well, even if a relay repeats a sender ID.
    iv.set(decode(message).subarray(0, 8))
    new DataView(iv.buffer).setUint32(8, counter)
    return {
      name: 'AES-GCM',
      iv,
      tagLength: 128,
      additionalData: utf8.encode(JSON.stringify([1, room, sender, name, message, counter])),
    }
  }
  return {
    room,
    proof,
    async writer(sender: string, name: string) {
      const key = await senderKey(sender)
      let counter = 0
      return async (text: string, message: string): Promise<Envelope> => {
        if (!validText(text) || !id(message) || counter === 0xffffffff) throw Error('Invalid message')
        const n = ++counter
        const ciphertext = await crypto.subtle.encrypt(
          params(sender, name, message, n),
          key,
          utf8.encode(text),
        )
        return { id: message, counter: n, body: encode(new Uint8Array(ciphertext)) }
      }
    },
    async open(p: Packet) {
      const bytes = decode(p.body)
      if (encode(bytes) !== p.body) throw Error('Noncanonical ciphertext')
      const data = await crypto.subtle.decrypt(
        params(p.sender, p.name, p.id, p.counter),
        await senderKey(p.sender),
        bytes,
      )
      const text = new TextDecoder('utf-8', { fatal: true }).decode(data)
      if (!validText(text)) throw Error('Invalid message')
      return text
    },
  }
}
export type Keys = Awaited<ReturnType<typeof keysFor>>
