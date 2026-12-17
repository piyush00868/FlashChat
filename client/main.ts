import { lengthOf, limits, titles, validName, validText, type Kind } from '../shared/limits.js'
import { errors, type Roster } from '../shared/protocol.js'
import { keysFor, randomId, readCode } from './crypto.js'
import { Channel, type View } from './channel.js'
import { $, input, button, dialog, panel, setup, toast } from './ui.js'
import * as log from './transcript.js'

declare global {
  interface Window {
    flashInvite?: string
  }
}
setup()
const name = input('#name'),
  code = input('#code'),
  entry = $<HTMLFormElement>('#entry-form')
const home = $('#home'),
  chat = $('#chat'),
  issue = $('#entry-error')
const draft = $<HTMLTextAreaElement>('#draft'),
  composer = $<HTMLFormElement>('#composer')
const send = button('#composer button')
let channel: Channel | undefined,
  invite = '',
  opening = false,
  online = false
let me = '',
  kind: Kind,
  roster: Roster | undefined
const myIds = new Set<string>()

function entryError(text: string, field?: HTMLInputElement) {
  issue.textContent = text
  field?.setAttribute('aria-invalid', 'true')
  field?.focus()
}
function clearError() {
  issue.textContent = ''
  name.removeAttribute('aria-invalid')
  code.removeAttribute('aria-invalid')
}
function fillInvite(raw: string) {
  clearError()
  const parsed = readCode(raw, location.origin)
  if (parsed) code.value = parsed
  else entryError(errors.invalid, code)
}
if (window.flashInvite) {
  fillInvite(window.flashInvite)
  delete window.flashInvite
  name.focus()
}
window.addEventListener('hashchange', () => {
  const raw = location.hash.slice(1)
  history.replaceState(null, '', '/')
  if (home.hidden || !raw) return
  fillInvite(raw)
  name.focus()
})
entry.oninput = clearError
button('#paste').onclick = async () => {
  try {
    fillInvite(await navigator.clipboard.readText())
  } catch {
    entryError('Paste your room code directly into this field.', code)
  }
}
function choose(show: boolean) {
  $('#choices').hidden = !show
  button('#create').setAttribute('aria-expanded', String(show))
}
function checkName() {
  clearError()
  if (validName(name.value)) return true
  entryError('Enter a name with 1–24 characters and no control characters.', name)
  return false
}
button('#create').onclick = () => {
  if (!checkName()) return
  choose(!!$('#choices').hidden)
  if (!$('#choices').hidden) button('#pair').focus()
}
entry.onkeydown = (e) => {
  if (e.key === 'Escape') {
    choose(false)
    button('#create').focus()
  }
}
entry.onsubmit = (e) => {
  e.preventDefault()
  void openRoom()
}
button('#pair').onclick = () => void openRoom('pair')
button('#group').onclick = () => void openRoom('group')
function busy(active: boolean) {
  opening = active
  for (const control of entry.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input,button'))
    control.disabled = active
  entry.setAttribute('aria-busy', String(active))
}
async function openRoom(type?: Kind) {
  if (opening || !checkName()) return
  if (!crypto.subtle) return entryError('Encryption requires a secure browser connection.')
  const secret = type ? randomId() : readCode(code.value, location.origin)
  if (!secret) return entryError(errors.invalid, code)
  busy(true)
  try {
    invite = secret
    const keys = await keysFor(secret)
    if (!opening) return
    channel = new Channel(keys, name.value.trim(), view)
    channel.start(type)
  } catch {
    exit('Could not start encryption. Check your browser and connection.')
  }
}

function presence(state: Roster) {
  const previous = roster
  roster = state
  if (previous) {
    for (const m of previous.members)
      if (!state.members.some((p) => m.id === p.id)) log.notice(m.name + ' left')
    for (const m of state.members)
      if (!previous.members.some((p) => m.id === p.id)) log.notice(m.name + ' joined')
    if (previous.host !== me && state.host === me) toast('You’re now the host')
    if (previous.locked !== state.locked) log.notice(state.locked ? 'Room locked' : 'Room unlocked')
  }
  $('#count').textContent = state.members.length + '/' + limits.seats[kind]
  button('#people').setAttribute(
    'aria-label',
    'Participants, ' + $('#count').textContent + (state.locked ? ', room locked' : ''),
  )
  $('#locked').classList.toggle('hidden', !state.locked)
  const typing = state.members.filter((m) => m.typing && m.id !== me).map((m) => m.name)
  $('#typing').textContent = typing.length
    ? typing.join(', ') + (typing.length === 1 ? ' is' : ' are') + ' typing…'
    : ''
  const list = $('#participants ul')
  list.replaceChildren(
    ...state.members.map((m) => {
      const row = document.createElement('li'),
        label = document.createElement('bdi'),
        tag = document.createElement('small')
      label.textContent = m.name + (m.id === me ? ' (you)' : '')
      tag.textContent = [m.id === state.host ? 'Host' : '', m.typing ? 'Typing…' : '']
        .filter(Boolean)
        .join(' · ')
      row.append(label, tag)
      return row
    }),
  )
  const pairFull = kind === 'pair' && state.members.length === 2
  $('#rule').textContent = pairFull
    ? 'One-to-one rooms lock automatically. If someone leaves, the host can unlock the room for a replacement.'
    : state.locked
      ? 'Room locked. Nobody else can join.'
      : 'Room open. Anyone with the invite can join an available seat and read recent history.'
  button('#lock').hidden = state.host !== me || pairFull
  button('#lock').textContent = state.locked ? 'Unlock room' : 'Lock room'
}
function connection(active: boolean) {
  online = active
  $('#connection').hidden = active
  $('#security').hidden = !active
  button('#people').disabled = !active
  draft.disabled = !active
  updateDraft()
}
function exit(reason: string) {
  const joined = !chat.hidden
  dialog.close()
  channel = undefined
  invite = me = ''
  myIds.clear()
  roster = undefined
  log.reset()
  draft.value = ''
  $('#typing').textContent = ''
  $('#participants ul').replaceChildren()
  $('#theme-slot').append(button('#theme'))
  chat.hidden = true
  home.hidden = false
  online = false
  busy(false)
  if (joined) {
    entry.reset()
    choose(false)
  }
  clearError()
  if (reason) entryError(reason, joined || reason === errors.taken ? name : code)
  else name.focus()
}
const view: View = {
  ready(session, history) {
    const first = chat.hidden
    me = session.self
    kind = session.kind
    myIds.add(me)
    roster = undefined
    $('#kind').textContent = titles[kind]
    entry.reset()
    choose(false)
    busy(false)
    home.hidden = true
    chat.hidden = false
    $('#chat-theme').append(button('#theme'))
    connection(true)
    presence(session)
    log.restore(history, myIds, session.members.length === 1)
    if (first && !matchMedia('(pointer: coarse)').matches) draft.focus()
    else if (!first) toast('Reconnected')
  },
  paused() {
    connection(false)
    dialog.close()
    log.pause()
    $('#typing').textContent = ''
  },
  roster: presence,
  pending: log.optimistic,
  failed: log.fail,
  received: (line) => log.receive(line, line.packet.sender === me),
  error: toast,
  exit,
}
button('#security').onclick = () => panel('privacy', 'End-to-end encrypted')
button('#people').onclick = () => panel('participants', 'Participants')
button('#more').onclick = () => panel('options', 'Room options')
for (const selector of ['#invite', '#mobile-invite'])
  button(selector).onclick = () => panel('share', 'Invite to room')
for (const selector of ['#leave', '#mobile-leave']) button(selector).onclick = () => channel?.stop()
button('#lock').onclick = () => {
  if (roster?.locked) panel('unlock', 'Unlock room?')
  else channel?.lock(true)
}
button('#confirm').onclick = () => {
  channel?.lock(false)
  dialog.close()
}
for (const control of document.querySelectorAll<HTMLButtonElement>('[data-copy]')) {
  control.onclick = async () => {
    if (!invite) return
    const link = control.dataset.copy === 'link'
    const value = link ? location.origin + '/#' + invite : invite
    const session = channel
    try {
      await navigator.clipboard.writeText(value)
      if (channel !== session) return
      dialog.close()
      toast(link ? 'Invite link copied' : 'Room code copied')
    } catch {
      if (channel !== session) return
      panel('manual', link ? 'Copy invite link' : 'Copy code')
      const field = input('#manual input')
      field.value = value
      field.select()
    }
  }
}

function updateDraft() {
  const length = lengthOf(draft.value)
  send.disabled = !online || !validText(draft.value)
  $('#remaining').textContent = length >= limits.message - 100 ? length + '/' + limits.message : ''
  draft.setAttribute('aria-invalid', String(length > limits.message))
  draft.style.height = 'auto'
  draft.style.height = Math.min(draft.scrollHeight, 160) + 'px'
}
draft.oninput = () => {
  updateDraft()
  channel?.typing(!!draft.value.trim())
}
draft.onkeydown = (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault()
    if (!e.repeat) composer.requestSubmit()
  }
}
composer.onsubmit = (e) => {
  e.preventDefault()
  if (!online || !validText(draft.value) || !channel?.submit(draft.value)) return
  draft.value = ''
  updateDraft()
  draft.focus()
}
window.addEventListener('pagehide', () => {
  channel?.stop()
  opening = false
  entry.reset()
  busy(false)
})
document.documentElement.dataset.ready = 'true'
