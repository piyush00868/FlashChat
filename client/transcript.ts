import { $, button } from './ui.js'
import type { Line } from './channel.js'
import { limits } from '../shared/limits.js'

const clock = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })
const lines = $('#lines'),
  scroll = $('#scroll'),
  latest = button('#latest')
const pending = new Map<string, HTMLElement>()
let unseen = 0
const atEnd = () => scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 48
function clearCount() {
  unseen = 0
  latest.hidden = true
}
function jump() {
  scroll.scrollTop = scroll.scrollHeight
  clearCount()
}
latest.onclick = jump
scroll.onscroll = () => {
  if (atEnd()) clearCount()
}

function append(el: HTMLElement, notify = false) {
  const follow = atEnd()
  $('#empty').hidden = true
  // A peer's accepted packet can reach us before our pending sends are sequenced.
  const firstPending = notify ? pending.values().next().value : undefined
  if (firstPending?.isConnected) firstPending.before(el)
  else lines.append(el)
  if (follow) jump()
  else if (notify) {
    unseen++
    latest.hidden = false
    $('#latest span').textContent = unseen + ' new message' + (unseen > 1 ? 's' : '')
  }
  // Keep a bounded live transcript. Browser scroll anchoring preserves the reader's place.
  if (lines.childElementCount > limits.replay) lines.firstElementChild?.remove()
}
export function notice(value: string) {
  const el = document.createElement('p')
  el.className = 'notice'
  el.textContent = value
  append(el)
}
function bubble(text: string | null, author: string, own: boolean, time: number) {
  const row = document.createElement('article')
  row.className = own ? 'mine' : ''
  const meta = document.createElement('div')
  const sender = document.createElement('bdi')
  sender.textContent = own ? 'You' : author
  const stamp = document.createElement('time')
  stamp.textContent = clock.format(time)
  stamp.dateTime = new Date(time).toISOString()
  meta.append(sender, stamp)
  const body = document.createElement('p')
  body.dir = 'auto'
  body.textContent = text ?? 'Message could not be verified.'
  if (text === null) row.classList.add('invalid')
  row.append(meta, body)
  return row
}

export function reset() {
  lines.replaceChildren()
  $('#announce').textContent = ''
  pending.clear()
  clearCount()
}
export function restore(history: Line[], mine: Set<string>, alone: boolean) {
  reset()
  const fragment = document.createDocumentFragment()
  for (const { packet: p, text } of history)
    fragment.append(bubble(text, p.name, mine.has(p.sender), p.time))
  lines.append(fragment)
  $('#empty').hidden = history.length > 0 || !alone
  if (!history.length && !alone) notice('You joined the room')
  jump()
}
export function optimistic(id: string, text: string) {
  const row = bubble(text, '', true, Date.now())
  row.querySelector('time')!.textContent = 'Sending…'
  pending.set(id, row)
  append(row)
}
export function fail(id: string, reason: string) {
  const row = pending.get(id)
  if (row) {
    row.classList.add('invalid')
    row.querySelector('time')!.textContent = reason
    pending.delete(id)
  }
}
export function pause() {
  for (const id of pending.keys()) fail(id, 'Delivery unknown')
}
export function receive({ packet: p, text }: Line, own: boolean) {
  const row = own && pending.get(p.id)
  if (row) {
    if (text === null) {
      fail(p.id, 'Could not verify')
      return
    }
    const stamp = row.querySelector('time')!
    stamp.dateTime = new Date(p.time).toISOString()
    stamp.textContent = clock.format(p.time)
    pending.delete(p.id)
    return
  }
  append(bubble(text, p.name, own, p.time), !own)
  if (!own) $('#announce').textContent = p.name + ' — ' + (text ?? 'Unverified message')
}
