import { createElement, Eye, EyeOff } from 'lucide'
import { errors, fromServer, id, type Listing, type RoomSpec } from '../shared/protocol.js'
import { limits, validName, validPassword, validTitle } from '../shared/limits.js'
import { keysFor, randomId, type Keys } from './crypto.js'
import { $, input, button } from './ui.js'

declare global {
  interface Window {
    flashInvite?: string
  }
}

const modal = $<HTMLDialogElement>('#access')
const form = $<HTMLFormElement>('#entry-form')
const name = input('#name'),
  title = input('#title'),
  password = input('#password'),
  capacity = input('#capacity')
const search = input('#search'),
  list = $('#room-list'),
  status = $('#status')
const empty = $('#no-rooms'),
  issue = $('#entry-error'),
  submit = button('#join')
const rooms = new Map<string, Listing>()
const rows = new Map<string, HTMLElement>()
const fold = (s: string) => s.normalize('NFKC').toLowerCase()
let socket: WebSocket | undefined,
  retry: number | undefined,
  delay = 500
let synced = false,
  selected: Listing | undefined,
  busy = false,
  generation = 0
let invite = window.flashInvite
let suspended = false
delete window.flashInvite

function render() {
  const query = fold(search.value.trim())
  let matches = 0
  for (const [key, row] of rows) {
    row.hidden = !fold(rooms.get(key)!.title).includes(query)
    if (!row.hidden) matches++
  }
  empty.hidden = matches > 0 || !synced
  if (!empty.hidden) {
    $('#no-rooms h2').textContent = query ? 'No matching rooms' : 'No rooms yet'
    $('#no-rooms p').textContent = query
      ? 'Try a different room name.'
      : 'Create a room to start chatting.'
    button('#first-room').textContent = query ? 'Clear search' : 'Create the first room'
  }
}

function display(room: Listing) {
  const key = room.room
  rooms.set(key, room)
  let row = rows.get(key)
  if (!row) {
    const template = $<HTMLTemplateElement>('#room-template')
    row = template.content.firstElementChild!.cloneNode(true) as HTMLElement
    rows.set(key, row)
    list.append(row)
    row.querySelector('button')!.onclick = () => open(rooms.get(key))
  }
  row.querySelector('bdi')!.textContent = room.title
  row.querySelector('.seats span')!.textContent = room.size + '/' + room.capacity
  const join = row.querySelector('button')!
  const blocked = room.size >= room.capacity ? 'Full' : room.locked ? 'Locked' : ''
  join.disabled = !!blocked
  join.firstChild!.textContent = blocked || 'Join room'
  join.setAttribute('aria-label', blocked ? room.title + ' · ' + blocked : 'Join room ' + room.title)
}

function clearDirectory() {
  rooms.clear()
  rows.clear()
  list.replaceChildren()
  synced = false
  render()
}
function disconnect() {
  clearTimeout(retry)
  const old = socket
  socket = undefined
  old?.close()
  clearDirectory()
}
function openInvite() {
  if (!invite || !synced) return
  const target = id(invite) ? rooms.get(invite) : undefined
  invite = undefined
  if (target) open(target)
  else $('#lobby-alert').textContent = errors.invalid
}

function watch() {
  if (suspended || socket || $('#home').hidden) return
  status.textContent = delay === 500 ? 'Connecting' : 'Reconnecting'
  status.classList.remove('live')
  const ws = (socket = new WebSocket(
    (location.protocol === 'https:' ? 'wss' : 'ws') + '://' + location.host + '/ws',
  ))
  ws.onopen = () => ws.send(JSON.stringify({ v: 2, t: 'watch' }))
  ws.onmessage = ({ data }) => {
    if (socket !== ws) return
    const e = typeof data === 'string' && data.length <= limits.frameBytes ? fromServer(data) : null
    switch (e?.t) {
      case 'listed':
        display(e.listing)
        break
      case 'removed':
        rooms.delete(e.room)
        rows.get(e.room)?.remove()
        rows.delete(e.room)
        if (selected?.room === e.room && !busy) {
          modal.close()
          $('#lobby-alert').textContent = errors.invalid
        }
        break
      case 'synced':
        synced = true
        delay = 500
        status.textContent = 'Live'
        status.classList.add('live')
        openInvite()
        break
      default:
        ws.close()
        return
    }
    if (synced) render()
  }
  ws.onclose = () => {
    if (socket !== ws) return
    socket = undefined
    clearDirectory()
    status.textContent = 'Reconnecting'
    status.classList.remove('live')
    retry = window.setTimeout(watch, delay)
    delay = Math.min(8000, delay * 2)
  }
}

function setVisible(visible: boolean) {
  password.type = visible ? 'text' : 'password'
  const toggle = button('#show-password')
  toggle.setAttribute('aria-pressed', String(visible))
  toggle.setAttribute('aria-label', visible ? 'Hide password' : 'Show password')
  toggle.replaceChildren(createElement(visible ? EyeOff : Eye))
}

function setBusy(value: boolean) {
  busy = value
  for (const field of form.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input,button'))
    field.disabled = value
  button('#dismiss').disabled = value
  submit.textContent = value
    ? selected
      ? 'Joining…'
      : 'Creating…'
    : selected
      ? 'Join room'
      : 'Create room'
  form.setAttribute('aria-busy', String(value))
  updateCapacity()
}
function updateCapacity() {
  button('#less').disabled = busy || capacity.valueAsNumber <= limits.minSeats
  button('#more-seats').disabled = busy || capacity.valueAsNumber >= limits.maxSeats
}
function error(text: string, field?: HTMLInputElement) {
  issue.textContent = text
  field?.setAttribute('aria-invalid', 'true')
  field?.focus()
}
function clearError() {
  issue.textContent = ''
  for (const field of [name, title, password, capacity]) field.removeAttribute('aria-invalid')
}
function open(room?: Listing) {
  $('#lobby-alert').textContent = ''
  if (room && (room.locked || room.size >= room.capacity)) {
    $('#lobby-alert').textContent = room.locked ? errors.locked : errors.full
    return
  }
  selected = room
  form.reset()
  clearError()
  setVisible(false)
  setBusy(false)
  $('#access-title').textContent = room ? 'Join ' + room.title : 'Create room'
  $('#room-fields').hidden = $('#create-fields').hidden = !!room
  $('#access-note').textContent = room
    ? 'You can read the last 100 messages. The room ends when its creator leaves.'
    : 'Leaving or refreshing ends the room for everyone.'
  modal.showModal()
  name.focus()
}

type Enter = (keys: Keys, name: string, target: RoomSpec | string) => void
export function setupLobby(enter: Enter) {
  search.oninput = render
  button('#create').onclick = () => open()
  button('#first-room').onclick = () => {
    if (search.value.trim()) {
      search.value = ''
      render()
      search.focus()
    } else open()
  }
  button('#dismiss').onclick = () => modal.close()
  modal.oncancel = (e) => {
    if (busy) e.preventDefault()
  }
  modal.onclick = (e) => {
    if (!busy && e.target === modal) modal.close()
  }
  modal.onclose = () => {
    if (!modal.open) {
      form.reset()
      selected = undefined
      clearError()
    }
  }
  button('#show-password').onclick = () => setVisible(password.type === 'password')
  button('#less').onclick = () => {
    capacity.stepDown()
    updateCapacity()
    clearError()
  }
  button('#more-seats').onclick = () => {
    capacity.stepUp()
    updateCapacity()
    clearError()
  }
  form.oninput = () => {
    clearError()
    updateCapacity()
  }
  form.onsubmit = async (e) => {
    e.preventDefault()
    if (busy) return
    clearError()
    if (!validName(name.value)) return error('Enter a name with 1–24 characters.', name)
    if (!selected && !validTitle(title.value))
      return error('Enter a room name with 1–40 characters.', title)
    if (!validPassword(password.value))
      return error('Use a room password with 8–128 characters.', password)
    if (!selected && (!capacity.value || !capacity.validity.valid))
      return error('Choose a whole number from 2 to 10.', capacity)
    if (!crypto.subtle) return error('Use a secure connection to start encryption.')
    const target = selected?.room ?? { title: title.value.trim(), capacity: capacity.valueAsNumber }
    const attempt = ++generation
    setBusy(true)
    try {
      const keys = await keysFor(selected?.salt ?? randomId(), password.value)
      if (attempt !== generation) return
      enter(keys, name.value.trim(), target)
    } catch {
      if (attempt !== generation) return
      setBusy(false)
      error('Could not start a secure session. Please try again.')
    }
  }
  window.addEventListener('hashchange', () => {
    const raw = location.hash.slice(1)
    history.replaceState(null, '', '/')
    if (!busy && !modal.open && !$('#home').hidden) {
      invite = raw
      openInvite()
    }
  })
  window.addEventListener('pagehide', () => {
    suspended = true
    busy = false
    generation++
    disconnect()
    modal.close()
    form.reset()
    search.value = ''
  })
  window.addEventListener('pageshow', (e) => {
    suspended = false
    if (e.persisted) watch()
  })
  watch()
}
export function entered() {
  busy = false
  disconnect()
  modal.close()
  form.reset()
  search.value = ''
}
export function returned(reason: string) {
  if (suspended) return
  if (modal.open && busy) {
    setBusy(false)
    if (reason !== errors.invalid) {
      error(
        reason,
        reason === errors.taken
          ? name
          : reason === errors.duplicate
            ? title
            : reason === errors.password
              ? password
              : undefined,
      )
      if (reason === errors.password) password.select()
      return
    }
    modal.close()
  }
  $('#lobby-alert').textContent = reason
  watch()
  if (!reason) search.focus()
}
