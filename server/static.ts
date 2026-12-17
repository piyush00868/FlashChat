import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import type { RequestListener } from 'node:http'
import { extname, join } from 'node:path'
import { gzipSync } from 'node:zlib'

const types: Record<string, string> = {
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
}

// Only build artifacts are addressable. Compress once at boot.
export function staticAssets(dir: string, origins: Set<string>): RequestListener {
  const files = new Map<string, { type: string; raw: Buffer; gzip: Buffer }>()
  for (const name of readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
    const type = types[extname(name)]
    if (!type) continue
    const raw = readFileSync(join(dir, name))
    files.set('/' + name.replaceAll('\\', '/'), { type, raw, gzip: gzipSync(raw, { level: 9 }) })
  }
  const boot = files
    .get('/index.html')!
    .raw.toString()
    .match(/<script id="boot">([\s\S]+?)<\/script>/)?.[1]
  if (!boot) throw Error('Missing bootstrap script')
  const hash = createHash('sha256').update(boot).digest('base64')
  const endpoints = Array.from(origins, (o) => o.replace(/^http/, 'ws') + '/ws').join(' ')
  const csp = `default-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'; script-src 'self' 'sha256-${hash}'; connect-src ${endpoints}; style-src 'self'; font-src 'self'; img-src 'self'`
  return (req, res) => {
    const name = req.url === '/' ? '/index.html' : req.url!
    const file = files.get(name)
    if (!file) {
      res.writeHead(404)
      return res.end()
    }
    const gzip =
      /\bgzip\b/.test(req.headers['accept-encoding'] ?? '') && file.gzip.length < file.raw.length
    const bytes = gzip ? file.gzip : file.raw
    if (gzip) res.setHeader('Content-Encoding', 'gzip')
    if (name.startsWith('/assets/'))
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    res.writeHead(200, {
      'Content-Security-Policy': csp,
      'Content-Type': file.type,
      'Content-Length': bytes.length,
      Vary: 'Accept-Encoding',
    })
    res.end(bytes)
  }
}
