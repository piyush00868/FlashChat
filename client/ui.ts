import {
  createElement,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  UserRound,
  UserPlus,
  UsersRound,
  Smile,
  Search,
  Minus,
  Eye,
  MessageCircle,
  Hash,
  Plus,
  Moon,
  Sun,
  ShieldCheck,
  Zap,
  Lock,
  LogOut,
  Ellipsis,
  Copy,
  Link,
  X,
} from 'lucide'
const icons = {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  UserRound,
  UserPlus,
  UsersRound,
  Smile,
  Search,
  Minus,
  Eye,
  MessageCircle,
  Hash,

  Plus,
  ShieldCheck,
  Zap,
  Lock,
  LogOut,
  Ellipsis,
  Copy,
  Link,
  X,
}
export const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!
export const button = (selector: string) => $<HTMLButtonElement>(selector)
export const input = (selector: string) => $<HTMLInputElement>(selector)

export function setup() {
  const template = $<HTMLTemplateElement>('#room-template')
  for (const el of [
    ...document.querySelectorAll<HTMLElement>('[data-icon]'),
    ...template.content.querySelectorAll<HTMLElement>('[data-icon]'),
  ]) {
    const icon = createElement(icons[el.dataset.icon as keyof typeof icons])
    if (el.id) icon.id = el.id
    icon.setAttribute('aria-hidden', 'true')
    el.replaceWith(icon)
  }
  const theme = button('#theme')
  const root = document.documentElement
  function render() {
    const dark = root.dataset.theme === 'dark'
    theme.title = 'Switch to ' + (dark ? 'light' : 'dark') + ' theme'
    theme.setAttribute('aria-label', theme.title)
    theme.replaceChildren(createElement(dark ? Sun : Moon))
  }
  render()
  theme.onmousedown = (e) => e.preventDefault()
  theme.onclick = () => {
    root.dataset.theme = root.dataset.theme === 'dark' ? 'light' : 'dark'
    try {
      localStorage.setItem('theme', root.dataset.theme)
    } catch {
      /* session only */
    }
    render()
  }
  const viewport = window.visualViewport
  function resize() {
    if (!viewport) return
    root.style.setProperty('--view', viewport.height + 'px')
    root.style.setProperty('--offset', viewport.offsetTop + 'px')
  }
  resize()
  viewport?.addEventListener('resize', resize)
  viewport?.addEventListener('scroll', resize)
}

export const dialog = $<HTMLDialogElement>('#panel')
export function panel(id: string, title: string) {
  $('#panel-title').textContent = title
  dialog.querySelectorAll('section').forEach((s) => (s.hidden = s.id !== id))
  if (!dialog.open) dialog.showModal()
  else button('#close').focus()
}
button('#close').onclick = () => dialog.close()
dialog.onclick = (e) => {
  if (e.target === dialog) dialog.close()
}
dialog.onclose = () => {
  input('#manual input').value = ''
}

let timeout: number
export function toast(value: string) {
  clearTimeout(timeout)
  $('#toast').textContent = value
  timeout = window.setTimeout(() => ($('#toast').textContent = ''), 2300)
}
