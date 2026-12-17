import { chromium, type Page } from 'playwright'
import { cpus, release, platform } from 'node:os'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import type { createApp, settings } from '../server/http.js'
import type { staticAssets } from '../server/static.js'

const serverPath = '../dist/server/'
const server: { createApp: typeof createApp; settings: typeof settings } = await import(
  serverPath + 'http.js'
)
const assets: { staticAssets: typeof staticAssets } = await import(serverPath + 'static.js')
const config = server.settings({ PORT: '4038' })
const app = server.createApp(config, assets.staticAssets('dist/public', config.origins))
const url = 'http://127.0.0.1:' + config.port
const browser = await chromium.launch()
app.http.listen(config.port, '127.0.0.1')
const runs = 30
function report(label: string, values: number[]) {
  const ordered = [...values].sort((a, b) => a - b)
  const percentile = (p: number) => Number(ordered[Math.ceil(ordered.length * p) - 1].toFixed(2))
  console.log(label, { n: values.length, p50: percentile(0.5), p95: percentile(0.95) })
}
declare global {
  interface Window {
    navReady: number
    directoryReady: number
    clip: string
    receivedAt: number[]
    frameIntervals: number[]
  }
}
async function page() {
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  p.on('pageerror', (e) => console.error(e.name, e.message.slice(0, 100)))
  await p.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      value: {
        writeText: async (s: string) => {
          window.clip = s
        },
      },
    })
    const watch = new MutationObserver(() => {
      if (!document.documentElement?.dataset.ready) return
      watch.disconnect()
      document.querySelector('#search')?.getBoundingClientRect()
      window.navReady = performance.now()
    })
    watch.observe(document, { attributes: true, subtree: true, attributeFilter: ['data-ready'] })
    const directory = new MutationObserver(() => {
      if (!document.querySelector('#status.live')) return
      directory.disconnect()
      document.querySelector('#no-rooms')?.getBoundingClientRect()
      window.directoryReady = performance.now()
    })
    directory.observe(document, { attributes: true, subtree: true, attributeFilter: ['class'] })
  })
  await p.goto(url)
  await p.waitForFunction(() => window.navReady > 0, undefined, { timeout: 5000 })
  await p.evaluate(() => document.fonts.ready)
  await p.waitForSelector('#status.live')
  return p
}
const password = crypto.randomUUID()
async function enter(p: Page, code: string, name: string, expected = 0) {
  if (code) await p.waitForSelector('.room-row button:enabled')
  return p.evaluate(
    async ({ code, name, expected, password }) => {
      const el = (s: string) => document.querySelector<HTMLElement>(s)!
      el(code ? '.room-row button' : '#create').click()
      document.querySelector<HTMLInputElement>('#name')!.value = name
      document.querySelector<HTMLInputElement>('#title')!.value = 'Benchmark'
      document.querySelector<HTMLInputElement>('#password')!.value = password
      const start = performance.now()
      const done = new Promise<number>((resolve, reject) => {
        const m = new MutationObserver(() => {
          if (el('#entry-error').textContent) {
            m.disconnect()
            reject(Error('Admission failed'))
            return
          }
          if (el('#chat').hidden) return
          m.disconnect()
          const rows = document.querySelectorAll('article')
          if (rows.length !== expected || document.querySelector('.invalid')) {
            reject(Error('History mismatch'))
            return
          }
          ;(rows[rows.length - 1] || el('#draft')).getBoundingClientRect()
          resolve(performance.now() - start)
        })
        m.observe(document.body, { subtree: true, attributes: true, childList: true })
      })
      el('#join').click()
      return done
    },
    { code, name, expected, password },
  )
}
const leave = (p: Page) =>
  p.evaluate(() => {
    document.querySelector<HTMLButtonElement>('#leave')!.click()
    document.querySelector<HTMLButtonElement>('#confirm-leave')!.click()
  })
async function write(p: Page, i: number) {
  return p.evaluate((i) => {
    const draft = document.querySelector('textarea')!
    draft.value = 'sample ' + i
    const start = performance.timeOrigin + performance.now()
    document.querySelector<HTMLFormElement>('#composer')!.requestSubmit()
    document.querySelector('#lines article:last-child p')!.getBoundingClientRect()
    return { start, local: performance.timeOrigin + performance.now() - start }
  }, i)
}
try {
  console.log({
    platform: platform() + ' ' + release(),
    cpu: cpus()[0].model,
    threads: cpus().length,
    chromium: browser.version(),
    node: process.version,
  })
  const load: number[] = [],
    directory: number[] = [],
    bytes: number[] = [],
    create: number[] = [],
    rtt: number[] = []
  let host!: Page
  for (let i = 0; i < runs; i++) {
    const p = await page()
    const result = await p.evaluate(() => {
      const resources = [
        ...performance.getEntriesByType('navigation'),
        ...performance.getEntriesByType('resource'),
      ] as PerformanceResourceTiming[]
      return {
        load: window.navReady,
        directory: window.directoryReady,
        size: resources.reduce((sum, r) => sum + r.encodedBodySize, 0),
      }
    })
    load.push(result.load)
    directory.push(result.directory)
    bytes.push(result.size)
    const start = performance.now()
    await (await fetch(url + '/healthz')).text()
    rtt.push(performance.now() - start)
    create.push(await enter(p, '', 'Host'))
    if (i === runs - 1) host = p
    else {
      await p.close()
      if (i >= 7) await delay(2050) // respect the normal per-address creation budget
    }
  }
  report('home ms', load)
  report('live lobby ms', directory)
  report('encoded bytes', bytes)
  report('warm HTTP health round trip ms', rtt)
  report('create ms', create)
  const code = await host.evaluate(() => {
    document.querySelector<HTMLButtonElement>('#empty [data-copy=name]')!.click()
    return window.clip
  })
  assert.ok(code === 'Benchmark')
  const reader = await page()
  const empty: number[] = [],
    full: number[] = []
  for (let i = 0; i < runs; i++) {
    empty.push(await enter(reader, code, 'Guest' + i))
    if (i < runs - 1) await leave(reader)
  }
  report('empty join ms', empty)
  await reader.evaluate(() => {
    window.receivedAt = []
    new MutationObserver((records) => {
      for (const r of records)
        for (const node of r.addedNodes)
          if (node instanceof HTMLElement && node.matches('article')) {
            node.getBoundingClientRect()
            window.receivedAt.push(performance.timeOrigin + performance.now())
          }
    }).observe(document.querySelector('#lines')!, { childList: true })
  })
  const actions = []
  for (let i = 0; i < 100; i++) {
    actions.push(await write(host, i))
    await delay(138)
  }
  await reader.waitForFunction(() => window.receivedAt.length === 100)
  const end = await reader.evaluate(() => window.receivedAt)
  report(
    'optimistic DOM+layout ms',
    actions.map((x) => x.local),
  )
  report(
    'decrypted delivery DOM+layout ms',
    actions.map((x, i) => end[i] - x.start),
  )
  await leave(reader)
  for (let i = 0; i < runs; i++) {
    full.push(await enter(reader, code, 'Late' + i, 100))
    if (i < runs - 1) await leave(reader)
  }
  report('full join ms', full)
  const others = []
  for (let i = 0; i < 8; i++) {
    const peer = await page()
    await enter(peer, code, 'Other' + i, 100)
    others.push(peer)
  }
  await reader.bringToFront()
  await reader.waitForFunction(() => document.querySelector('#count')!.textContent === '10/10')
  await reader.evaluate(() => {
    const scroll = document.querySelector<HTMLElement>('#scroll')!,
      draft = document.querySelector('textarea')!
    window.frameIntervals = []
    let prev = 0
    function tick(time: number) {
      if (prev) window.frameIntervals.push(time - prev)
      prev = time
      scroll.scrollTop = 2000 + 1500 * Math.sin(time / 400)
      if (window.frameIntervals.length % 6 === 0) {
        draft.value = 'x'.repeat((window.frameIntervals.length % 60) + 1)
        draft.dispatchEvent(new Event('input'))
      }
      if (window.frameIntervals.length < 300) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  for (let i = 0; i < 60; i++) {
    await write(others[i % 8], i)
    await delay(75)
  }
  await reader.waitForFunction(
    () => window.frameIntervals.length === 300 && document.querySelectorAll('article').length === 160,
  )
  const intervals = await reader.evaluate(() => window.frameIntervals)
  report('10-person frame interval ms', intervals)
  console.log(
    'mean fps',
    Number((300000 / intervals.reduce((a, b) => a + b, 0)).toFixed(2)),
    'frames >25ms',
    intervals.filter((x) => x > 25).length,
  )
} finally {
  await browser.close()
  await app.close()
}
