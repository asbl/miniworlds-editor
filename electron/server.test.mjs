import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { serve } from './server.mjs'

const root = mkdtempSync(join(tmpdir(), 'mw-electron-'))
writeFileSync(join(root, 'index.html'), '<html>editor</html>')
writeFileSync(join(root, 'config.json'), '{"pyodideBase":"./pyodide/"}')
writeFileSync(join(root, 'app.js'), 'console.log(1)')

let server
beforeAll(async () => { server = await serve(root) })
afterAll(async () => { await server?.close(); rmSync(root, { recursive: true, force: true }) })

describe('local desktop server', () => {
  it('serves the editor with a secure origin, MIME types and a CSP', async () => {
    expect(server.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
    const index = await fetch(server.origin + '/')
    expect(index.status).toBe(200)
    expect(await index.text()).toBe('<html>editor</html>')
    expect(index.headers.get('content-type')).toContain('text/html')
    const csp = index.headers.get('content-security-policy') ?? ''
    expect(csp).toContain("worker-src 'self' blob:")
    // the page is served from 127.0.0.1:port, so 'self' is that origin: no wildcard for local ports
    expect(csp).not.toContain('http://127.0.0.1:*')
    expect(csp).not.toContain('http://localhost:*')
    const script = await fetch(server.origin + '/app.js')
    expect(script.headers.get('content-type')).toContain('text/javascript')
    const config = await fetch(server.origin + '/config.json')
    expect(config.headers.get('cache-control')).toBe('no-cache')
  })

  it('does not serve files outside the build and answers unknown paths with 404', async () => {
    expect((await fetch(server.origin + '/missing.js')).status).toBe(404)
    const traversal = await fetch(server.origin + '/%2e%2e/%2e%2e/etc/passwd')
    expect(traversal.status).toBeGreaterThanOrEqual(400)
    expect(await traversal.text()).not.toContain('root:')
  })
})
