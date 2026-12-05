import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { apiDocsDe } from './docs.de'

/**
 * `docs.de.ts` is a lookup table: the key is the engine's English doc line, the value the German one. Nothing checks
 * that at runtime — a wrong key simply falls back to English, and a duplicate key silently overwrites the line above.
 * These checks read the source text, because the object literal cannot show duplicates anymore.
 */
const source = readFileSync(new URL('./docs.de.ts', import.meta.url), 'utf8')
const entriesOf = (text: string): [string, string][] => {
  const body = text.slice(text.indexOf('{') + 1, text.lastIndexOf('}'))
  const row = /^\s*("(?:[^"\\]|\\.)*")\s*:\s*("(?:[^"\\]|\\.)*")\s*,?\s*$/gm
  const out: [string, string][] = []
  for (let match = row.exec(body); match; match = row.exec(body)) out.push([JSON.parse(match[1] as string), JSON.parse(match[2] as string)])
  return out
}
const entries = entriesOf(source)
const count = (text: string, pattern: RegExp) => (text.match(pattern) ?? []).length

describe('docs.de', () => {
  it('has a line per entry and no duplicates (a duplicate wins silently)', () => {
    expect(entries.length).toBe(Object.keys(apiDocsDe).length)
    const seen = new Set<string>()
    const duplicates = entries.filter(([key]) => (seen.has(key) ? true : (seen.add(key), false))).map(([key]) => key)
    expect(duplicates).toEqual([])
  })

  it('keeps every line a key the lookup can find', () => {
    // translateDoc() collapses whitespace and trims before looking up: a key with a trailing space or a line break never matches
    for (const [key] of entries) {
      expect(key).toBe(key.replace(/\s+/g, ' ').trim())
      expect(key.length).toBeGreaterThan(0)
      expect(key.length).toBeLessThanOrEqual(300)
    }
  })

  it('translates (no entry simply repeats the English line)', () => {
    const untranslated = entries.filter(([key, value]) => key === value || value.trim() === '').map(([key]) => key)
    expect(untranslated).toEqual([])
  })

  it('keeps the markup of a line intact', () => {
    for (const [key, value] of entries) {
      // odd counts mean a dropped opening or closing mark; text order may differ, well-formedness may not
      expect(count(value, /`/g) % 2, `backticks in "${value}"`).toBe(0)
      expect(count(value, /\*\*/g) % 2, `bold marks in "${value}"`).toBe(0)
      if (key.trim().endsWith('.')) expect(value.trim(), `sentence "${value}"`).toMatch(/[.?!]$/)
    }
  })

  it('covers the reference instead of shrinking quietly', () => {
    // a broken regeneration would empty the table and every doc line would silently fall back to English
    expect(entries.length).toBeGreaterThan(300)
    expect(count(source, /^\s*"(?:[^"\\]|\\.)*"\s*:/gm)).toBe(entries.length)
  })
})
