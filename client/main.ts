import { lengthOf, limits, validText } from '../shared/limits.js'
import type { Roster } from '../shared/protocol.js'
import { Channel, type View } from './channel.js'
import { $, input, button, dialog, panel, setup, toast } from './ui.js'
import * as log from './transcript.js'
import { setupLobby, entered, returned } from './lobby.js'
import { setupEmoji } from './emoji.js'

setup()
const home = $('#home'),
  chat = $('#chat')
const draft = $<HTMLTextAreaElement>('#draft'),
  composer = $<HTMLFormElement>('#composer')
const emoji = setupEmoji(draft)
const send = button('#send')
let channel: Channel | undefined,
  invite = '',
  online = false
let me = '',
  capacity = 0,
  roomName = '',
  roster: Roster | undefined
const myIds = new Set<string>()
function presence(state: Roster) {
  const previous = roster
  roster = state
  if (previous) {
    for (const m of previous.members)
      if (!state.members.some((p) => m.id === p.id)) log.notice(m.name + ' left')
    for (const m of state.members)
      if (!previous.members.some((p) => m.id === p.id)) log.notice(m.name + ' joined')
    if (previous.locked !== state.locked) log.notice(state.locked ? 'Room locked' : 'Room unlocked')
  }
  $('#count').textContent = state.members.length + '/' + capacity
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
  const pairFull = capacity === 2 && state.members.length === 2
  $('#rule').textContent = pairFull
    ? 'One-to-one rooms lock automatically. If the guest leaves, the creator can unlock the room for a replacement.'
    : state.locked
      ? 'Room locked. Nobody else can join.'
      : 'Room open. Anyone with the password can join an available seat and read recent history.'
  button('#lock').hidden = state.host !== me || pairFull
  button('#lock').textContent = state.locked ? 'Unlock room' : 'Lock room'
}
function connection(active: boolean) {
  online = active
  $('#connection').hidden = active
  $('#security').hidden = !active
  button('#people').disabled = !active
  draft.disabled = !active
  emoji(active)
  updateDraft()
}
function exit(reason: string) {
  channel = undefined
  if (!chat.hidden) {
    dialog.close()
    invite = me = roomName = ''
    myIds.clear()
    roster = undefined
    log.reset()
    draft.value = ''
    emoji(false)
    $('#typing').textContent = ''
    $('#room-label').textContent = ''
    $('#kind').textContent = ''
    $('#kind').removeAttribute('title')
    $('#participants ul').replaceChildren()
    $('#theme-slot').append(button('#theme'))
    chat.hidden = true
    home.hidden = false
    online = false
  }
  returned(reason)
}
const view: View = {
  ready(session, history) {
    const first = chat.hidden
    me = session.self
    capacity = session.capacity
    invite = session.room
    roomName = session.title
    myIds.add(me)
    roster = undefined
    $('#kind').textContent = roomName
    $('#kind').title = roomName
    $('#room-label').textContent = roomName
    if (first) entered()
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
for (const selector of ['#leave', '#mobile-leave'])
  button(selector).onclick = () => {
    const creator = roster?.host === me
    panel('leave-check', creator ? 'End room for everyone?' : 'Leave room?')
    $('#leave-warning').textContent = creator
      ? 'You created this room. Leaving will disconnect everyone and delete the chat history immediately.'
      : 'You’ll lose your draft. You can rejoin with the password if the room is still open and has a free seat.'
    button('#confirm-leave').textContent = creator ? 'End room' : 'Leave room'
    button('#cancel-leave').focus()
  }
button('#cancel-leave').onclick = () => dialog.close()
button('#confirm-leave').onclick = () => channel?.stop()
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
    const value = link ? location.origin + '/#' + invite : roomName
    const session = channel
    try {
      await navigator.clipboard.writeText(value)
      if (channel !== session) return
      dialog.close()
      toast(link ? 'Invite link copied' : 'Room name copied')
    } catch {
      if (channel !== session) return
      panel('manual', link ? 'Copy invite link' : 'Copy room name')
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
setupLobby((keys, name, target) => {
  channel = new Channel(keys, name, view)
  channel.start(target)
})
window.addEventListener('pagehide', () => {
  channel?.stop()
})
document.documentElement.dataset.ready = 'true'
