import { describe, expect, it } from 'vitest'
import { pinnedSha, pinsFor } from './pins.mjs'

const sha = 'a'.repeat(64)

describe('pinned checksums of the Pyodide core files', () => {
  it('returns the pin of the version that is being mirrored', () => {
    const pins = { pyodide: '0.29.5', files: { 'pyodide.asm.wasm': sha } }
    expect(pinnedSha(pins, '0.29.5', 'pyodide.asm.wasm')).toBe(sha)
  })

  it('has no pin for another version, an unknown file, junk or nothing', () => {
    const pins = { pyodide: '0.29.5', files: { 'pyodide.asm.wasm': sha, broken: 'not-a-checksum' } }
    expect(pinnedSha(pins, '0.29.6', 'pyodide.asm.wasm')).toBeNull() // pins are renewed with PYODIDE_VERSION
    expect(pinnedSha(pins, '0.29.5', 'pyodide.mjs')).toBeNull()
    expect(pinnedSha(pins, '0.29.5', 'broken')).toBeNull()
    expect(pinnedSha(null, '0.29.5', 'pyodide.asm.wasm')).toBeNull()
  })

  it('writes the pins sorted by name', () => {
    const pins = pinsFor('0.29.5', { 'b.js': sha, 'a.wasm': sha })
    expect(pins).toEqual({ pyodide: '0.29.5', files: { 'a.wasm': sha, 'b.js': sha } })
    expect(Object.keys(pins.files)).toEqual(['a.wasm', 'b.js'])
  })
})
