// Serves the built editor from a local loopback address. file:// would break Service Workers, OPFS and input().
// No npm dependencies: a plain Node server lives in the Electron main process (and is unit-testable on its own).
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'

export const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-eval'", // pygame-ce needs eval in Pyodide
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  // `'self'` covers the local server this app is served from; anything else here would let a project's Python talk to
  // every service on the machine (dev servers, routers, local model servers)
  "connect-src 'self' https://pypi.org https://files.pythonhosted.org https://backend.editor.opencoding.de",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ')

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
  '.wasm': 'application/wasm',
  '.py': 'text/plain; charset=utf-8',
  '.zip': 'application/zip',
  '.whl': 'application/octet-stream',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
}

/** Start a read-only static server; returns its origin and an async close(). */
export async function serve(root, { host = '127.0.0.1', port = 0 } = {}) {
  const base = resolve(root)
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', `http://${host}`)
      let pathname = decodeURIComponent(url.pathname)
      if (pathname.endsWith('/')) pathname += 'index.html'
      const file = resolve(base, `.${pathname}`)
      if (file !== base && !file.startsWith(base + sep)) {
        res.writeHead(403).end('forbidden')
        return
      }
      const body = await readFile(file)
      res.writeHead(200, {
        'content-type': MIME[extname(file).toLowerCase()] ?? 'application/octet-stream',
        'cache-control': file.endsWith('config.json') ? 'no-cache' : 'public, max-age=3600',
        'content-security-policy': CSP,
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
      })
      res.end(body)
    } catch {
      // Unknown paths are answered with 404, never with the SPA shell: an editor served on an arbitrary
      // address must not pretend that every path is its own page.
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('not found')
    }
  })
  await new Promise((ok, fail) => {
    server.once('error', fail)
    server.listen(port, host, () => { server.off('error', fail); ok() })
  })
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('local server has no TCP address')
  return {
    origin: `http://${host}:${address.port}`,
    close: () => new Promise((ok, fail) => server.close((error) => (error ? fail(error) : ok()))),
  }
}
