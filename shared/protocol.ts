import { limits, validName } from './limits.js'

// Strict guards double as the wire types. No unrecognized properties on either side.
type Guard<T> = (x: unknown) => x is T
type Value<G> = G extends Guard<infer T> ? T : never
function shape<S extends Record<string, Guard<unknown>>>(
  fields: S,
): Guard<{ [K in keyof S]: Value<S[K]> }> {
  const entries = Object.entries(fields)
  return (x): x is { [K in keyof S]: Value<S[K]> } =>
    typeof x === 'object' &&
    x !== null &&
    !Array.isArray(x) &&
    Object.keys(x).length === entries.length &&
    entries.every(([k, guard]) => Object.hasOwn(x, k) && guard((x as Record<string, unknown>)[k]))
}
function oneOf<const T extends readonly (string | number)[]>(...choices: T): Guard<T[number]> {
  return (x): x is T[number] => choices.some((c) => c === x)
}
const version = oneOf(1)
const flag: Guard<boolean> = (x): x is boolean => typeof x === 'boolean'
const num: Guard<number> = (x): x is number =>
  typeof x === 'number' && Number.isSafeInteger(x) && x >= 0
const name: Guard<string> = (x): x is string =>
  typeof x === 'string' && validName(x) && x === x.trim()
export const id: Guard<string> = (x): x is string =>
  typeof x === 'string' && /^[\w-]{21}[AQgw]$/.test(x)
const digest: Guard<string> = (x): x is string =>
  typeof x === 'string' && /^[\w-]{42}[AEIMQUYcgkosw048]$/.test(x)
const body: Guard<string> = (x): x is string =>
  typeof x === 'string' &&
  x.length >= 23 &&
  x.length <= Math.ceil(((limits.message * 4 + 16) * 4) / 3) &&
  x.length % 4 !== 1 &&
  /^[\w-]+$/.test(x)
const counter: Guard<number> = (x): x is number => num(x) && x > 0 && x <= 0xffffffff
const kind = oneOf('pair', 'group')
const peer = shape({ id, name, typing: flag })
export type Peer = Value<typeof peer>
const members: Guard<Peer[]> = (x): x is Peer[] =>
  Array.isArray(x) && x.length > 0 && x.length <= limits.seats.group && x.every(peer)
const roster = { members, host: id, locked: flag }
const admission = { room: digest, proof: digest, name }
const envelope = { id, counter, body }
const packet = shape({ ...envelope, sender: id, name, time: num, seq: num })
export type Packet = Value<typeof packet>
export const errors = {
  invalid: 'That room has ended or the code is invalid',
  full: 'Room full',
  locked: 'Room locked',
  taken: 'That name is taken',
  busy: 'Service busy. Try again shortly.',
  limited: 'Too many requests. Try again shortly.',
  denied: 'Action not allowed',
  replay: 'Duplicate or stale message',
  bad: 'Invalid request',
} as const
const reason: Guard<keyof typeof errors> = (x): x is keyof typeof errors =>
  typeof x === 'string' && Object.hasOwn(errors, x)
const client = [
  shape({ v: version, t: oneOf('create'), ...admission, kind }),
  shape({ v: version, t: oneOf('join'), ...admission }),
  shape({ v: version, t: oneOf('send'), ...envelope }),
  shape({ v: version, t: oneOf('lock'), locked: flag }),
  shape({ v: version, t: oneOf('typing'), active: flag }),
  shape({ v: version, t: oneOf('leave') }),
]
const server = [
  shape({ v: version, t: oneOf('welcome'), self: id, kind, ...roster, through: num }),
  shape({ v: version, t: oneOf('roster'), ...roster }),
  shape({ v: version, t: oneOf('message'), packet }),
  shape({ v: version, t: oneOf('ready', 'ended') }),
  shape({ v: version, t: oneOf('error'), reason }),
  shape({ v: version, t: oneOf('failed'), reason, id }),
]
export type ClientEvent = Value<(typeof client)[number]>
export type ServerEvent = Value<(typeof server)[number]>
export type Roster = Extract<ServerEvent, { t: 'roster' | 'welcome' }>
export type Envelope = Pick<Packet, 'counter' | 'id' | 'body'>
function parse<T>(raw: string, guards: Guard<T>[]): T | null {
  try {
    const value: unknown = JSON.parse(raw)
    for (const check of guards) if (check(value)) return value
  } catch {
    /* invalid frame */
  }
  return null
}
export const fromClient = (raw: string) => parse<ClientEvent>(raw, client)
export const fromServer = (raw: string) => parse<ServerEvent>(raw, server)
