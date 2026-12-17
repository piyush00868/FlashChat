import { createServer, type IncomingMessage, type RequestListener } from 'node:http'
import { isIP } from 'node:net'
import { WebSocketServer } from 'ws'
import { limits } from '../shared/limits.js'
import { Quota } from './limits.js'
import { Relay } from './rooms.js'

export function settings(env: NodeJS.ProcessEnv) {
  const port = Number(env.PORT || 3000)
  const production = env.NODE_ENV === 'production' || !!env.RENDER_EXTERNAL_URL
  const origins = new Set<string>()
  if (!production) {
    origins.add('http://localhost:' + port)
    origins.add('http://127.0.0.1:' + port)
  }
  for (const value of [env.RENDER_EXTERNAL_URL, ...(env.ALLOWED_ORIGINS ?? '').split(',')]) {
    if (!value?.trim()) continue
    const url = new URL(value.trim())
    if (
      url.protocol !== 'https:' ||
      url.origin !== value.trim() ||
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
    )
      throw Error('Expected an exact public HTTPS origin')
    origins.add(url.origin)
  }
  if (!origins.size) throw Error('Configure RENDER_EXTERNAL_URL or ALLOWED_ORIGINS')
  return { port, production, origins }
}
type Settings = ReturnType<typeof settings>

// The production listener must sit behind the TLS terminator, never on a public plain HTTP port.
export function createApp(config: Settings, assets: RequestListener) {
  const { origins, production } = config
  const relay = new Relay()
  const sockets = new WebSocketServer({
    noServer: true,
    perMessageDeflate: false,
    maxPayload: limits.frameBytes,
  })
  const quotas = new Map<string, Quota>()
  let draining = false
  const secure = (req: IncomingMessage) => !production || req.headers['x-forwarded-proto'] === 'https'
  const http = createServer((req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()')
    if (req.url === '/healthz' && req.method === 'GET') {
      res.writeHead(draining ? 503 : 200, { 'Content-Type': 'text/plain' })
      return res.end(draining ? 'draining' : 'ok')
    }
    if (!secure(req)) {
      res.writeHead(403)
      return res.end()
    }
    if (production) res.setHeader('Strict-Transport-Security', 'max-age=31536000')
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405)
      return res.end()
    }
    assets(req, res)
  })
  http.maxConnections = limits.connections + 100
  http.requestTimeout = 15000
  http.headersTimeout = 10000
  http.on('upgrade', (req, socket, head) => {
    const reject = (status: string) =>
      socket.end('HTTP/1.1 ' + status + '\r\nConnection: close\r\n\r\n')
    const origin = req.headers.origin
    if (draining || sockets.clients.size >= limits.connections)
      return reject('503 Service Unavailable')
    if (
      !secure(req) ||
      !origin ||
      !origins.has(origin) ||
      req.url !== '/ws' ||
      req.headers.host !== new URL(origin).host
    )
      return reject('403 Forbidden')
    // Trust only the rightmost hop appended by the configured reverse proxy.
    const forwarded = req.headers['x-forwarded-for']?.toString().split(',').at(-1)?.trim()
    const address =
      production && forwarded && isIP(forwarded) ? forwarded : (req.socket.remoteAddress ?? 'local')
    let quota = quotas.get(address)
    if (!quota) {
      if (quotas.size >= 4096) return reject('503 Service Unavailable')
      quota = new Quota()
      quotas.set(address, quota)
    }
    const q = quota
    q.last = Date.now()
    if (q.active >= limits.perAddress || !q.upgrade.take()) return reject('429 Too Many Requests')
    sockets.handleUpgrade(req, socket, head, (ws) => {
      q.active++
      relay.connect(ws, q, () => {
        q.active--
        q.last = Date.now()
      })
    })
  })
  const sweep = setInterval(() => {
    for (const [key, q] of quotas) if (!q.active && Date.now() - q.last > 120000) quotas.delete(key)
  }, 60000).unref()
  function drain() {
    if (draining) return
    draining = true
    clearInterval(sweep)
    relay.drain()
  }
  async function close() {
    drain()
    const force = setTimeout(() => {
      for (const ws of sockets.clients) ws.terminate()
      http.closeAllConnections()
    }, 2000)
    await Promise.all([
      new Promise<void>((resolve) => http.close(() => resolve())),
      new Promise<void>((resolve) => sockets.close(() => resolve())),
    ])
    clearTimeout(force)
  }
  return { http, relay, drain, close }
}
