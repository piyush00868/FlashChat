export const limits = {
  seats: { pair: 2, group: 10 },
  name: 24,
  message: 2000,
  history: 100,
  replay: 512,
  typingMs: 3000,
  typingThrottleMs: 900,
  pingMs: 15000,
  pongMs: 10000,
  admissionMs: 10000,
  retriesMs: [400, 1000, 2200, 4000],
  frameBytes: 16 * 1024,
  bufferedBytes: 1536 * 1024,
  rooms: 100,
  connections: 500,
  perAddress: 60,
  // Token bucket sizes and sustained refills per second.
  create: [10, 0.5],
  join: [60, 3],
  send: [16, 8],
  upgrade: [80, 5],
  events: [60, 20],
} as const
export type Kind = keyof typeof limits.seats
export const titles = { pair: 'One-to-one', group: 'Group' }
export const lengthOf = (value: string) => Array.from(value).length
export const validName = (name: string) =>
  Boolean(name.trim()) &&
  !/[\p{Cc}\p{Cs}\p{Bidi_Control}\p{Zl}\p{Zp}]/u.test(name) &&
  /[^\p{Default_Ignorable_Code_Point}\s]/u.test(name) &&
  lengthOf(name.trim()) <= limits.name
export const validText = (value: string) =>
  !!value.trim() && !/\p{Cs}/u.test(value) && lengthOf(value) <= limits.message
