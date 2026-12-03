/**
 * Checksums of Pyodide's core files (and of its lock file), pinned in the repository.
 *
 * The lock file carries a checksum for every *package*, but not for itself and not for the six core files — a mirror,
 * a proxy or a compromised CDN could therefore hand the build a modified `pyodide.asm.wasm` and nothing would notice.
 * These pins close that gap: `scripts/selfhost.mjs` refuses to mirror a core file it has no pin for.
 */

export const PINS_FILE = 'scripts/pyodide-pins.json'

/** The files a pin is required for: without them the mirror does not run. */
export const PINNED_CORE = ['pyodide.mjs', 'pyodide.js', 'pyodide.asm.js', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json']

const SHA256 = /^[0-9a-f]{64}$/

/**
 * The pinned checksum of one core file, or null when it is not pinned — either because the pins belong to a different
 * Pyodide version (they have to be renewed together with `PYODIDE_VERSION`) or because the entry is missing or junk.
 */
export function pinnedSha(pins, version, name) {
  if (!pins || pins.pyodide !== version) return null
  const sha = pins.files?.[name]
  return typeof sha === 'string' && SHA256.test(sha) ? sha : null
}

/** The pin file to write after a fresh download: same shape, names sorted, so a diff stays readable. */
export function pinsFor(version, files) {
  const sorted = Object.keys(files)
    .sort()
    .map((name) => [name, files[name]])
  return { pyodide: version, files: Object.fromEntries(sorted) }
}
