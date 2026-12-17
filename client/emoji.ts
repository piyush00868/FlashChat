import { $, button } from './ui.js'
import { lengthOf, limits } from '../shared/limits.js'

const choices = [
  '😀',
  '😂',
  '🥰',
  '😍',
  '😎',
  '😭',
  '🤣',
  '😊',
  '😉',
  '😅',
  '🤔',
  '🙃',
  '🥳',
  '😴',
  '😢',
  '😮',
  '😬',
  '😤',
  '👍',
  '👎',
  '👏',
  '🙌',
  '🙏',
  '👋',
  '🤝',
  '💪',
  '❤️',
  '🖤',
  '💯',
  '🔥',
  '✨',
  '⚡',
  '🎉',
  '🚀',
  '👀',
  '✅',
]
export function setupEmoji(draft: HTMLTextAreaElement) {
  const toggle = button('#emoji'),
    picker = $('#emojis')
  function show(open: boolean) {
    picker.hidden = !open
    toggle.setAttribute('aria-expanded', String(open))
    if (open) picker.querySelector('button')?.focus({ preventScroll: true })
  }
  for (const emoji of choices) {
    const option = document.createElement('button')
    option.type = 'button'
    option.textContent = emoji
    option.onclick = () => {
      const start = draft.selectionStart,
        end = draft.selectionEnd
      const next = draft.value.slice(0, start) + emoji + draft.value.slice(end)
      if (lengthOf(next) > limits.message) {
        $('#remaining').textContent = 'Too long'
        return
      }
      draft.setRangeText(emoji, start, end, 'end')
      draft.dispatchEvent(new Event('input', { bubbles: true }))
      show(false)
      draft.focus()
    }
    picker.append(option)
  }
  toggle.onclick = () => show(!!picker.hidden)
  document.addEventListener('keydown', (e) => {
    if (!picker.hidden && e.key === 'Escape') {
      show(false)
      toggle.focus()
    }
  })
  const dismiss = (event: Event) => {
    const target = event.target as Node
    if (!picker.hidden && !picker.contains(target) && !toggle.contains(target)) show(false)
  }
  document.addEventListener('pointerdown', dismiss)
  document.addEventListener('focusin', dismiss)
  return (enabled: boolean) => {
    toggle.disabled = !enabled
    if (!enabled) show(false)
  }
}
