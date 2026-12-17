import { test, expect, chromium, firefox, type Browser, type Page } from '@playwright/test'
import { randomId } from '../client/crypto.js'

// Each test creates multiple independent profiles. Release all their seats
// before the next test observes the public directory.
test.afterEach(async ({ browser }) => {
  await Promise.all(browser.contexts().map((context) => context.close()))
})

declare global {
  interface Window {
    testSocket: WebSocket
    clip: string
  }
}
async function load(browser: Browser, width = 1440, baseURL?: string) {
  const p = await browser.newPage({
    ...(baseURL ? { baseURL } : {}),
    viewport: { width, height: 800 },
    colorScheme: 'dark',
    reducedMotion: 'reduce',
  })
  await p.addInitScript(() => {
    // Keep the clipboard private to the test. The socket itself uses the native network stack.
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (s: string) => {
          window.clip = s
        },
        readText: async () => window.clip,
      },
    })
    window.WebSocket = class extends WebSocket {
      constructor(url: string | URL, protocols?: string | string[]) {
        super(url, protocols)
        window.testSocket = this
      }
    }
  })
  await p.goto('/')
  await p.waitForSelector('html[data-ready]')
  return p
}
const roomPassword = randomId()
async function create(p: Page, capacity = 10, title = 'Coffee club') {
  await p.click('#create')
  await p.fill('#name', 'Host')
  await p.fill('#title', title)
  await p.fill('#password', roomPassword)
  await p.fill('#capacity', String(capacity))
  await p.click('#join')
  await p.waitForSelector('#draft')
  return title
}
async function join(p: Page, title: string, name = 'Guest') {
  await p.getByRole('button', { name: 'Join room ' + title, exact: true }).click()
  await p.fill('#name', name)
  await p.fill('#password', roomPassword)
  await p.press('#password', 'Enter')
  await p.waitForSelector('#draft')
}
async function send(p: Page, value: string) {
  await p.fill('#draft', value)
  await p.press('#draft', 'Enter')
}
async function disconnect(p: Page) {
  await p.evaluate(() => window.testSocket.close())
  await expect(p.locator('#draft')).toBeDisabled()
}

test('A04 A07 cross-engine pair, creator exit and failed encryption', async ({
  browser,
  browserName,
  baseURL,
}) => {
  const other = await (browserName === 'chromium' ? firefox : chromium).launch()
  try {
    const a = await load(browser)
    const b = await load(other, 360, baseURL)
    const code = await create(a, 2)
    await join(b, code)
    await expect(b.locator('#locked')).toBeVisible()
    const one = randomId(),
      two = randomId()
    await Promise.all([send(a, one), send(b, two)])
    await expect(a.locator('article')).toHaveCount(2)
    await expect(b.locator('article')).toHaveCount(2)
    const rows = async (p: Page) => p.locator('article p').allTextContents()
    const actual = await rows(a)
    expect(
      actual.includes(one) && actual.includes(two) && actual.join() === (await rows(b)).join(),
    ).toBe(true)
    let sends = 0
    await b.evaluate(() => {
      const original = window.testSocket.send.bind(window.testSocket)
      window.testSocket.send = (data) => {
        if (typeof data === 'string' && JSON.parse(data).t === 'send') window.clip = 'unexpected'
        original(data)
      }
      Object.defineProperty(crypto.subtle, 'encrypt', {
        value: async () => {
          throw Error()
        },
      })
    })
    await send(b, randomId())
    await expect(b.locator('article.invalid time')).toHaveText('Encryption failed')
    sends = await b.evaluate(() => Number(window.clip === 'unexpected'))
    expect(sends).toBe(0)
    await expect(a.locator('article')).toHaveCount(2)
    await a.click('#leave')
    await expect(a.locator('#cancel-leave')).toBeFocused()
    await expect(a.locator('#leave-warning')).toContainText('everyone')
    await a.click('#cancel-leave')
    await expect(b.locator('#count')).toHaveText('2/2')
    await a.click('#leave')
    await a.click('#confirm-leave')
    await expect(b.locator('#lobby-alert')).toContainText('creator left')
    await expect(b.locator('article')).toHaveCount(0)
    await expect(a.locator('#no-rooms')).toBeVisible()
  } finally {
    await other.close()
  }
})

test('A01 A07 A08 A09 invite parsing, encrypted delivery and storage boundaries', async ({
  browser,
}) => {
  const a = await load(browser),
    b = await load(browser),
    c = await load(browser)
  const frames: string[] = [],
    logs: string[] = []
  for (const page of [a, b, c]) {
    page.on('websocket', (ws) => {
      ws.on('framesent', (f) => frames.push(f.payload.toString()))
      ws.on('framereceived', (f) => frames.push(f.payload.toString()))
    })
    page.on('console', (m) => logs.push(m.text()))
  }
  await a.click('#create')
  await a.click('#join')
  await expect(a.locator('#entry-error')).toContainText('name')
  await a.click('#dismiss')
  const code = await create(a)
  await a.click('#empty [data-copy=link]')
  const link = await a.evaluate(() => window.clip)
  await b.goto(link)
  await expect(b.locator('#name')).toBeFocused()
  expect(b.url().includes('#')).toBe(false)
  expect(link.includes(roomPassword)).toBe(false)
  await expect(b.locator('#access-title')).toContainText(code)
  await b.fill('#password', roomPassword)
  await b.fill('#name', 'host')
  await b.press('#name', 'Enter')
  await expect(b.locator('#entry-error')).toContainText('taken')
  await b.fill('#name', 'Guest')
  await b.click('#join')
  await b.waitForSelector('#draft')
  const sample = '<img src=x onerror=alert(1)>' + randomId()
  await send(a, sample)
  await b.waitForSelector('article p')
  expect((await b.textContent('article p')) === sample).toBe(true)
  await expect(b.locator('article img')).toHaveCount(0)
  await join(c, code, 'Late')
  expect((await c.textContent('article p')) === sample).toBe(true)
  await send(c, randomId())
  await expect(a.locator('article')).toHaveCount(2)
  expect(
    frames.length > 5 &&
      !frames.concat(logs).some((f) => f.includes(sample) || f.includes(roomPassword)),
  ).toBe(true)
  await b.click('#theme')
  expect(
    await b.evaluate(
      async () =>
        JSON.stringify(Object.keys(localStorage)) === '["theme"]' &&
        sessionStorage.length === 0 &&
        !document.cookie &&
        !(await caches.keys()).length &&
        (!indexedDB.databases || !(await indexedDB.databases()).length),
    ),
  ).toBe(true)
})
test('A04 A05 A06 open retry, lock refusal and expired links', async ({ browser }) => {
  const host = await load(browser),
    guest = await load(browser)
  const code = await create(host)
  await join(guest, code)
  await send(guest, randomId())
  await host.waitForSelector('article')
  await disconnect(guest)
  await expect(guest.locator('#draft')).toBeEnabled()
  await expect(guest.locator('article')).toHaveCount(1)
  await expect(host.locator('#count')).toHaveText('2/10')
  await host.click('#people')
  await host.click('#lock')
  await host.click('#close')
  await disconnect(guest)
  await expect(guest.locator('#lobby-alert')).toHaveText('Room locked')
  await host.click('#people')
  await host.click('#lock')
  await host.click('#confirm')
  await join(guest, code)
  await host.reload()
  await expect(guest.locator('#lobby-alert')).toContainText('ended')
  await expect(guest.locator('#no-rooms')).toBeVisible()
  await create(host, 2)
  await host.click('#empty [data-copy=link]')
  const link = await host.evaluate(() => window.clip)
  await host.reload()
  await expect(host.locator('#no-rooms')).toBeVisible()
  await guest.goto(link)
  await expect(guest.locator('#lobby-alert')).toContainText('ended')
})
test('A10 A11 keyboard-only, typing expiry, layouts, scroll preservation and IME', async ({
  browser,
}) => {
  const a = await load(browser, 768),
    b = await load(browser, 360)
  await expect(a.locator('html')).toHaveAttribute('data-theme', 'dark')
  await a.keyboard.press('Tab')
  await expect(a.locator('#theme')).toBeFocused()
  await a.keyboard.press('Enter')
  await a.reload()
  await expect(a.locator('html')).toHaveAttribute('data-theme', 'light')
  await a.focus('#search')
  await a.keyboard.press('Tab')
  await expect(a.locator('#create')).toBeFocused()
  await a.keyboard.press('Enter')
  await a.keyboard.type('Host')
  await a.keyboard.press('Tab')
  await a.keyboard.type('Test')
  await a.keyboard.press('Tab')
  await a.keyboard.type(roomPassword)
  await a.keyboard.press('Enter')
  await join(b, 'Test')
  await b.fill('#draft', randomId())
  await expect(a.locator('#typing')).toContainText('typing')
  await expect(a.locator('#typing')).toBeEmpty({ timeout: 5000 })
  await b.locator('#draft').dispatchEvent('keydown', { key: 'Enter', isComposing: true })
  await expect(a.locator('article')).toHaveCount(0)
  await b.press('#draft', 'Shift+Enter')
  expect((await b.inputValue('#draft')).includes('\n')).toBe(true)
  await b.press('#draft', 'Enter')
  await a.waitForSelector('article')
  await b.fill('#draft', '🪐'.repeat(2001))
  await expect(b.locator('#send')).toBeDisabled()
  await send(a, 'w'.repeat(2000))
  await expect(b.locator('article')).toHaveCount(2)
  await b.setViewportSize({ width: 360, height: 392 })
  await b.waitForFunction(() => document.querySelector('#chat')!.clientHeight === 392)
  await b.fill('#draft', 'draft')
  const pos = await b.evaluate(() => {
    const s = document.querySelector('#scroll')!
    s.scrollTop = 12
    const r = document.querySelector('#composer')!.getBoundingClientRect()
    return {
      y: s.scrollTop,
      fit:
        document.body.scrollWidth <= 360 &&
        s.scrollWidth === s.clientWidth &&
        r.bottom <= 392 &&
        r.top > 0,
    }
  })
  expect(pos.fit && pos.y > 0).toBe(true)
  await b.click('#theme')
  await expect(b.locator('#draft')).toHaveValue('draft')
  await expect(b.locator('article')).toHaveCount(2)
  expect(await b.evaluate(() => document.querySelector('#scroll')!.scrollTop)).toBe(pos.y)
  await send(a, randomId())
  await expect(b.locator('#latest')).toBeVisible()
  await b.click('#latest')
  await expect(b.locator('#latest')).toBeHidden()
  await b.click('#more')
  await b.click('#mobile-leave')
  await b.click('#cancel-leave')
  await expect(b.locator('#draft')).toHaveValue('draft')
  await b.click('#more')
  await b.click('#mobile-leave')
  await b.click('#confirm-leave')
  await expect(a.locator('#count')).toHaveText('1/10')
})
test('A08 A10 storage denial and manual copy', async ({ browser }) => {
  const a = await load(browser)
  await a.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw Error()
      },
    })
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: async () => {
        throw Error()
      },
    })
  })
  await a.reload()
  await a.click('#theme')
  await expect(a.locator('html')).toHaveAttribute('data-theme', 'light')
  await create(a)
  await a.click('#empty [data-copy=name]')
  await expect(a.locator('#manual input')).toBeFocused()
  await expect(a.locator('#manual input')).toHaveValue('Coffee club')
  await a.click('#close')
  await expect(a.locator('#manual input')).toHaveValue('')
})
test('real-time lobby, search, capacity, wrong password, emoji insertion and creator warning', async ({
  browser,
}) => {
  const host = await load(browser),
    guest = await load(browser, 390),
    observer = await load(browser)
  await expect(observer.locator('#no-rooms')).toBeVisible()
  await host.click('#first-room')
  await host.fill('#name', 'Creator')
  await host.fill('#title', 'Study Circle')
  await host.fill('#password', 'short')
  await host.click('#join')
  await expect(host.locator('#entry-error')).toContainText('8–128')
  await host.fill('#password', roomPassword)
  await host.fill('#capacity', '3')
  await host.click('#join')
  await expect(observer.locator('.seats')).toHaveText('1/3')
  await guest.fill('#search', 'other')
  await expect(guest.locator('#no-rooms')).toContainText('No matching')
  await guest.fill('#search', 'CIRcle')
  await guest.click('.room-row button')
  await guest.fill('#name', 'Guest')
  await guest.fill('#password', randomId())
  await guest.click('#join')
  await expect(guest.locator('#entry-error')).toContainText('Incorrect')
  await expect(guest.locator('article')).toHaveCount(0)
  await expect(observer.locator('.seats')).toHaveText('1/3')
  await guest.fill('#password', roomPassword)
  await guest.click('#join')
  await expect(observer.locator('.seats')).toHaveText('2/3')
  await guest.bringToFront()
  await guest.fill('#draft', 'ab')
  await guest.locator('#draft').evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(1, 1))
  await guest.click('#emoji')
  await guest.locator('#emojis button').first().click()
  expect((await guest.inputValue('#draft')) === 'a😀b').toBe(true)
  await guest.click('#send')
  await expect(host.locator('article')).toHaveCount(1)
  expect((await host.textContent('article p')) === 'a😀b').toBe(true)
  await host.click('#leave')
  await host.keyboard.press('Escape')
  await expect(host.locator('#draft')).toBeVisible()
  await host.click('#leave')
  await host.click('#confirm-leave')
  await expect(guest.locator('#lobby-alert')).toContainText('creator left')
  await expect(observer.locator('#no-rooms')).toBeVisible()
})
