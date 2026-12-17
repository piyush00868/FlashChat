import { randomBytes, timingSafeEqual } from 'node:crypto'
import { caseFold } from 'unicode-case-folding'
import { WebSocket } from 'ws'
import { limits } from '../shared/limits.js'
import {
  fromClient,
  type ClientEvent,
  type Packet,
  type ServerEvent,
  type Peer,
  type Listing,
  type errors,
} from '../shared/protocol.js'
import { Bucket, type Quota } from './limits.js'

const folded = (s: string) => caseFold(s.normalize('NFKC')).normalize('NFKC')

export class History {
  private items: Packet[] = []
  private cursor = 0
  append(p: Packet) {
    this.items[this.cursor] = p
    this.cursor = (this.cursor + 1) % limits.history
  }
  ordered() {
    return this.items.slice(this.cursor).concat(this.items.slice(0, this.cursor))
  }
  clear() {
    this.items = []
    this.cursor = 0
  }
}

class Room {
  readonly users = new Map<string, Member>()
  readonly history = new History()
  readonly ids = new Set<string>()
  locked = false
  seq = 0
  constructor(
    readonly salt: string,
    readonly proof: string,
    readonly title: string,
    readonly capacity: number,
  ) {}
  readonly lookup = randomBytes(16).toString('base64url')
  listing(): Listing {
    return {
      room: this.lookup,
      salt: this.salt,
      title: this.title,
      capacity: this.capacity,
      size: this.users.size,
      locked: this.locked,
    }
  }
  get host() {
    return this.users.keys().next().value!
  }
  roster() {
    return {
      locked: this.locked,
      host: this.host,
      members: Array.from(this.users.values(), (m) => m.peer),
    }
  }
  broadcast(event: ServerEvent, skip?: Member) {
    for (const user of this.users.values()) if (user !== skip) user.send(event)
  }
  presence(skip?: Member) {
    this.broadcast({ v: 2, t: 'roster', ...this.roster() }, skip)
  }
}
type Member = {
  peer: Peer
  room: Room
  send: (e: ServerEvent) => void
  end: () => void
  counter: number
  typingTimer?: NodeJS.Timeout
}
type Admission = Extract<ClientEvent, { t: 'create' | 'join' }>
export class Relay {
  readonly rooms = new Map<string, Room>()
  private readonly watchers = new Set<Member['send']>()
  private draining = false
  private publish(event: Extract<ServerEvent, { t: 'listed' | 'removed' }>) {
    if (!this.draining) for (const send of this.watchers) send(event)
  }
  private readonly sessions = new Set<() => void>()
  drain() {
    this.draining = true
    for (const stop of this.sessions) stop()
  }

  private enter(
    event: Admission,
    send: Member['send'],
    quota: Quota,
    end: () => void,
  ): Member | keyof typeof errors {
    if (!quota[event.t].take()) return 'limited'
    let room: Room | undefined
    if (event.t === 'create') {
      if (this.rooms.size >= limits.rooms) return 'busy'
      for (const open of this.rooms.values())
        if (folded(open.title) === folded(event.title)) return 'duplicate'
      room = new Room(event.salt, event.proof, event.title, event.capacity)
      this.rooms.set(room.lookup, room)
    } else {
      room = this.rooms.get(event.room)
      if (!room) return 'invalid'
      if (!quota.failedPasswords.take(false)) return 'limited'
      if (!timingSafeEqual(Buffer.from(room.proof), Buffer.from(event.proof))) {
        quota.failedPasswords.take()
        return 'password'
      }
      if (room.locked) return 'locked'
      if (room.users.size >= room.capacity) return 'full'
      for (const m of room.users.values())
        if (folded(m.peer.name) === folded(event.name)) return 'taken'
    }
    const peer = { name: event.name, id: randomBytes(16).toString('base64url'), typing: false }
    const member = { room, peer, send, end, counter: 0 }
    room.users.set(peer.id, member)
    if (room.capacity === 2 && room.users.size === 2) room.locked = true

    // This synchronous snapshot and ready barrier precede any later room event.
    send({
      v: 2,
      t: 'welcome',
      room: room.lookup,
      title: room.title,
      capacity: room.capacity,
      self: peer.id,
      through: room.seq,
      ...room.roster(),
    })
    for (const packet of room.history.ordered()) send({ v: 2, t: 'message', packet })
    send({ v: 2, t: 'ready' })
    room.presence(member)
    this.publish({ v: 2, t: 'listed', listing: room.listing() })
    return member
  }

  private leave(m: Member) {
    const { room, peer } = m
    clearTimeout(m.typingTimer)
    const creator = room.host === peer.id
    room.users.delete(peer.id)
    // Remove the room before closing peers. Their close handlers cannot revive it.
    if (!this.rooms.has(room.lookup)) return
    if (creator) {
      this.rooms.delete(room.lookup)
      room.history.clear()
      room.ids.clear()
      this.publish({ v: 2, t: 'removed', room: room.lookup })
      for (const guest of [...room.users.values()]) guest.end()
    } else {
      room.presence()
      this.publish({ v: 2, t: 'listed', listing: room.listing() })
    }
  }

  connect(ws: WebSocket, quota: Quota, onClose: () => void) {
    let member: Member | undefined
    let closed = false
    const events = new Bucket(limits.events),
      sends = new Bucket(limits.send)
    const send = (event: ServerEvent) => {
      if (closed || ws.readyState !== WebSocket.OPEN) return
      const data = JSON.stringify(event)
      if (ws.bufferedAmount + Buffer.byteLength(data) > limits.bufferedBytes) ws.terminate()
      else ws.send(data)
    }
    const fail = (reason: keyof typeof errors) => send({ v: 2, t: 'error', reason })
    const unjoined = setTimeout(() => finish(1008), limits.admissionMs)
    let deadline: NodeJS.Timeout | undefined
    const heartbeat = setInterval(() => {
      if (ws.readyState !== WebSocket.OPEN) return
      ws.ping()
      deadline = setTimeout(() => {
        cleanup()
        ws.terminate()
      }, limits.pongMs)
    }, limits.pingMs)
    ws.on('pong', () => clearTimeout(deadline))
    const stop = () => {
      send({ v: 2, t: 'ended', reason: this.draining ? 'shutdown' : 'creator' })
      finish(1001)
    }
    const cleanup = () => {
      if (closed) return
      closed = true
      this.sessions.delete(stop)
      this.watchers.delete(send)
      clearInterval(heartbeat)
      clearTimeout(deadline)
      clearTimeout(unjoined)
      if (member) this.leave(member)
      member = undefined
      onClose()
    }
    function finish(code: number) {
      cleanup()
      ws.close(code)
    }
    this.sessions.add(stop)
    ws.on('close', cleanup)
    ws.on('error', () => {
      cleanup()
      ws.terminate()
    })
    ws.on('pong', () => {
      if (!events.take()) finish(1008)
    })
    ws.on('ping', () => {
      if (!events.take()) finish(1008)
    })
    ws.on('message', (data, binary) => {
      if (closed) return
      if (binary || !events.take()) return finish(1008)
      const e = fromClient(data.toString())
      if (!e) {
        fail('bad')
        return finish(1008)
      }
      if (e.t === 'leave') return finish(1000)
      if (this.watchers.has(send)) return finish(1008)
      if (e.t === 'watch') {
        if (member) return fail('denied')
        clearTimeout(unjoined)
        this.watchers.add(send)
        for (const room of this.rooms.values()) send({ v: 2, t: 'listed', listing: room.listing() })
        send({ v: 2, t: 'synced' })
        return
      }
      if (e.t === 'join' || e.t === 'create') {
        if (member) return fail('denied')
        const result = this.enter(e, send, quota, stop)
        if (typeof result === 'string') {
          fail(result)
          return finish(1008)
        }
        member = result
        clearTimeout(unjoined)
        return
      }
      if (!member) return fail('denied')
      const { room, peer } = member
      switch (e.t) {
        case 'lock':
          if (room.host !== peer.id) return fail('denied')
          if (room.capacity === 2 && room.users.size === 2 && !e.locked) return fail('denied')
          if (room.locked !== e.locked) {
            room.locked = e.locked
            this.publish({ v: 2, t: 'listed', listing: room.listing() })
            room.presence()
          }
          break
        case 'typing':
          clearTimeout(member.typingTimer)
          if (e.active)
            member.typingTimer = setTimeout(() => {
              peer.typing = false
              room.presence()
            }, limits.typingMs)
          if (peer.typing !== e.active) {
            peer.typing = e.active
            room.presence()
          }
          break
        case 'send': {
          if (!sends.take()) return send({ v: 2, t: 'failed', id: e.id, reason: 'limited' })
          if (member.counter >= e.counter || room.ids.has(e.id))
            return send({ v: 2, t: 'failed', id: e.id, reason: 'replay' })
          member.counter = e.counter
          room.ids.add(e.id)
          if (room.ids.size > limits.replay) room.ids.delete(room.ids.values().next().value!)
          const packet: Packet = {
            id: e.id,
            body: e.body,
            counter: e.counter,
            name: peer.name,
            sender: peer.id,
            time: Date.now(),
            seq: ++room.seq,
          }
          room.history.append(packet)
          // The sender receives the same sequenced packet as its acceptance receipt.
          room.broadcast({ v: 2, t: 'message', packet })
          clearTimeout(member.typingTimer)
          if (peer.typing) {
            peer.typing = false
            room.presence()
          }
        }
      }
    })
  }
}
