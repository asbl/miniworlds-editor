// Prints raw and gzip sizes of everything in dist/.
// Budgets: the shell (loaded before the editor is usable) <= 2 MB gzip (S1). WebAssembly (ruff for lint and format) is
// fetched in the background right after the start by the language worker, not on first use; it is counted separately,
// <= 5 MB gzip, so the first paint is not delayed but the real download after the start is still bounded.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const totals = { shell: { raw: 0, gz: 0 }, lazy: { raw: 0, gz: 0 }, offline: { raw: 0, gz: 0 } }
// pyodide/ and wheels/ are written by scripts/selfhost.mjs after the build; like the mirrored index they are
// offline assets installed on demand, not part of the app shell. The shell budget stays comparable across deployments.
const OFFLINE_DIRS = new Set(['pyodide', 'wheels'])
const OFFLINE_FILES = new Set(['pypi-miniworlds.json'])
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) { if (!OFFLINE_DIRS.has(name)) walk(path); continue }
    const buf = readFileSync(path)
    if (OFFLINE_FILES.has(name)) {
      totals.offline.raw += buf.length
      totals.offline.gz += gzipSync(buf).length
      continue
    }
    const gz = gzipSync(buf).length
    const kind = name.endsWith('.wasm') ? 'lazy' : 'shell'
    totals[kind].raw += buf.length
    totals[kind].gz += gz
    console.log(`${(buf.length / 1024).toFixed(1).padStart(8)} KB raw ${(gz / 1024).toFixed(1).padStart(8)} KB gzip  ${kind === 'lazy' ? '(background) ' : ''}${path}`)
  }
}
walk('dist')
// Count the mirrored directories separately, without listing hundreds of files.
const addDir = (dir) => {
  if (!existsSync(dir)) return
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) addDir(path)
    else {
      const buf = readFileSync(path)
      totals.offline.raw += buf.length
      totals.offline.gz += gzipSync(buf).length
    }
  }
}
for (const dir of OFFLINE_DIRS) addDir(join('dist', dir))
const line = (label, t) => console.log(`${(t.raw / 1024).toFixed(1).padStart(8)} KB raw ${(t.gz / 1024).toFixed(1).padStart(8)} KB gzip  ${label}`)
line('SHELL', totals.shell)
line('BACKGROUND (wasm)', totals.lazy)
line('OFFLINE MIRROR (not loaded at start)', totals.offline)
const MB = 1024 * 1024
let failed = false
if (totals.shell.gz > 2 * MB) { console.error('Shell over budget (2 MB gzip)'); failed = true }
if (totals.lazy.gz > 5 * MB) { console.error('Background assets over budget (5 MB gzip)'); failed = true }
if (failed) process.exit(1)
