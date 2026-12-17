import { limits } from '../shared/limits.js'
import {
  fromServer,
  errors,
  type ClientEvent,
  type Roster,
  type Packet,
  type RoomSpec,
} from '../shared/protocol.js'
import { randomId, type Keys, type SessionKeys } from './crypto.js'

export type Welcome = Extract<Roster, { t: 'welcome' }>
export type Line = { packet: Packet; text: string | null }
export interface View {
  ready: (session: Welcome, history: Line[]) => void
  roster: (state: Roster) => void
  received: (line: Line) => void
  pending: (id: string, text: string) => void
  failed: (id: string, reason: string) => void
  paused: () => void
  error: (text: string) => void
  exit: (text: string) => void
}

const unavailable = 'Connection lost. Please try again.'
const unsafe = 'Could not verify the encrypted session. Please rejoin.'

export class Channel {
  private socket?: WebSocket
  private encrypt?: Awaited<ReturnType<SessionKeys['writer']>>
  private outgoing = Promise.resolve()
  private attempt = 0
  private live = false
  private retry?: number
  private timer?: number
  private lastTyping = 0
  private typingExpiry?: number
  private stopped = false

  constructor(
    private keys: Keys,
    private name: string,
    private view: View,
  ) {}

  start(target: RoomSpec | string) {
    if (this.stopped) return
    const scheme = location.protocol === 'https:' ? 'wss' : 'ws'
    const ws = (this.socket = new WebSocket(scheme + '://' + location.host + '/ws'))
    const current = () => ws === this.socket && !this.stopped
    let welcome: Welcome | undefined
    let session: SessionKeys | undefined
    let history: Packet[] = []
    let seq = 0,
      ready = false,
      backlog = 0
    let incoming = Promise.resolve()
    const seen = new Set<string>()
    this.timer = window.setTimeout(() => ws.close(), limits.admissionMs)
    ws.onopen = () => {
      if (!current()) return
      const props = { name: this.name, proof: this.keys.proof }
      this.send(
        typeof target === 'string'
          ? { v: 2, t: 'join', room: target, ...props }
          : { v: 2, t: 'create', salt: this.keys.salt, ...target, ...props },
      )
    }
    const decrypt = async (packet: Packet): Promise<Line> => {
      try {
        return { packet, text: await session!.open(packet) }
      } catch {
        return { packet, text: null }
      }
    }
    ws.onmessage = ({ data }) => {
      if (!current()) return
      const event =
        typeof data === 'string' && data.length <= limits.frameBytes ? fromServer(data) : null
      if (!event || ++backlog > limits.replay) return this.stop(unsafe)
      incoming = incoming
        .then(async () => {
          if (!current()) return
          switch (event.t) {
            case 'error':
              // A previous connection can still occupy this name while the relay
              // detects a network interruption. Let close schedule a bounded retry.
              if (
                !ready &&
                this.live &&
                event.reason === 'taken' &&
                this.attempt < limits.retriesMs.length
              ) {
                ws.close()
                return
              }
              if (!ready) return this.stop(errors[event.reason])
              return this.view.error(errors[event.reason])
            case 'failed':
              return this.view.failed(event.id, errors[event.reason])
            case 'ended':
              return this.stop(
                event.reason === 'creator'
                  ? 'The creator left. This room has ended.'
                  : 'This room ended because the server is restarting.',
              )
            case 'listed':
            case 'removed':
            case 'synced':
              return this.stop(unsafe)
            case 'welcome':
              if (welcome || !event.members.some((m) => m.id === event.self && m.name === this.name))
                return this.stop(unsafe)
              if (typeof target === 'string' && target !== event.room) return this.stop(unsafe)
              session = this.keys.session(event.room)
              welcome = event
              seq = Math.max(0, event.through - limits.history)
              break
            case 'message': {
              const p = event.packet
              if (!welcome || p.seq !== seq + 1 || (!ready && p.seq > welcome.through))
                return this.stop(unsafe)
              seq = p.seq
              if (seen.has(p.id)) return
              seen.add(p.id)
              if (seen.size > limits.replay) seen.delete(seen.values().next().value!)
              if (!ready) history.push(p)
              else {
                const line = await decrypt(p)
                if (current()) this.view.received(line)
              }
              break
            }
            case 'ready': {
              if (!welcome || ready || seq !== welcome.through) return this.stop(unsafe)
              const [encrypt, lines] = await Promise.all([
                session!.writer(welcome.self, this.name),
                Promise.all(history.map(decrypt)),
              ])
              if (!current()) return
              clearTimeout(this.timer)
              this.encrypt = encrypt
              history = []
              this.live = ready = true
              this.attempt = 0
              this.view.ready(welcome, lines)
              break
            }
            case 'roster':
              if (!ready) return this.stop(unsafe)
              this.view.roster(event)
          }
        })
        .catch(() => {
          if (current()) this.stop(unsafe)
        })
        .finally(() => {
          backlog--
        })
    }
    ws.onclose = () => {
      if (!current()) return
      clearTimeout(this.timer)
      this.socket = undefined
      this.encrypt = undefined
      this.outgoing = Promise.resolve()
      this.lastTyping = 0
      clearTimeout(this.typingExpiry)
      if (this.live && typeof target !== 'string')
        return this.stop('You disconnected. Your room has ended.')
      if (!this.live || this.attempt >= limits.retriesMs.length) return this.stop(unavailable)
      this.view.paused()
      this.retry = window.setTimeout(() => this.start(target), limits.retriesMs[this.attempt++])
    }
  }

  private send(e: ClientEvent) {
    const ws = this.socket
    if (!ws || ws.readyState !== WebSocket.OPEN || ws.bufferedAmount >= limits.bufferedBytes)
      return false
    ws.send(JSON.stringify(e))
    return true
  }
  lock(locked: boolean) {
    if (this.encrypt) this.send({ v: 2, t: 'lock', locked })
  }

  typing(active: boolean) {
    if (!this.encrypt) return
    clearTimeout(this.typingExpiry)
    if (active) {
      this.typingExpiry = window.setTimeout(() => this.typing(false), limits.typingMs)
      if (Date.now() - this.lastTyping < limits.typingThrottleMs) return
    } else if (!this.lastTyping) return
    this.lastTyping = active ? Date.now() : 0
    this.send({ v: 2, t: 'typing', active })
  }
  submit(text: string) {
    const encrypt = this.encrypt
    if (!encrypt || this.socket?.readyState !== WebSocket.OPEN) return false
    const id = randomId()
    this.view.pending(id, text)
    this.typing(false)
    this.outgoing = this.outgoing
      .then(async () => {
        if (encrypt !== this.encrypt) return
        const envelope = await encrypt(text, id)
        if (encrypt === this.encrypt && !this.send({ v: 2, t: 'send', ...envelope }))
          this.view.failed(id, 'Not sent')
      })
      .catch(() => {
        if (encrypt === this.encrypt) this.view.failed(id, 'Encryption failed')
      })
    return true
  }
  stop(reason = '') {
    if (this.stopped) return
    this.stopped = true
    clearTimeout(this.timer)
    clearTimeout(this.retry)
    clearTimeout(this.typingExpiry)
    this.encrypt = undefined
    this.send({ v: 2, t: 'leave' })
    this.socket?.close()
    this.socket = undefined
    this.view.exit(reason)
  }
}
