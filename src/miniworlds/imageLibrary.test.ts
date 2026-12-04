import { describe, expect, it } from 'vitest'
import { t, type MessageKey } from '../i18n'
import { de } from '../i18n/de'
import { CATEGORIES, LIBRARY, mimeOf, sizeOf } from './imageLibrary'

/**
 * The library is data, and the picture picker is only browser-tested: a duplicate id would silently give a shared
 * project the wrong picture, an unknown category would put a picture nowhere, and a missing label would show
 * `image.lib.roboter` as its tooltip.
 */
describe('image library', () => {
  it('has unique, file-name-safe ids and a picture in every category', () => {
    const ids = LIBRARY.map((item) => item.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ids) expect(id).toMatch(/^[a-z][a-z_]*$/) // the id is also `images/<id>.png` and the message key
    for (const category of CATEGORIES) expect(LIBRARY.filter((item) => item.category === category).length, category).toBeGreaterThan(0)
    expect(LIBRARY.every((item) => CATEGORIES.includes(item.category))).toBe(true)
    expect(LIBRARY.length).toBeGreaterThan(20)
  })

  it('names every picture in both languages, and keeps no label for a picture that is gone', () => {
    const unnamed = LIBRARY.filter((item) => {
      const key = `image.lib.${item.id}` as MessageKey
      return t(key, undefined, 'de') === key || t(key, undefined, 'en') === key
    }).map((item) => item.id)
    expect(unnamed).toEqual([])
    const ids = new Set(LIBRARY.map((item) => item.id))
    const leftovers = Object.keys(de).filter((key) => key.startsWith('image.lib.') && !ids.has(key.slice('image.lib.'.length)))
    expect(leftovers).toEqual([])
  })

  it('draws every picture itself (nothing is shipped as a file)', () => {
    for (const item of LIBRARY) expect(typeof item.draw).toBe('function')
  })

  it('sizes pictures the way the editor places them', () => {
    const square = LIBRARY.find((item) => item.category === 'figures')
    expect(sizeOf(square!)).toEqual([64, 64])
    const background = LIBRARY.find((item) => item.category === 'backgrounds')
    expect(sizeOf(background!)).toEqual([320, 240])
    const wide = { ...background!, size: [400, 200] as [number, number] }
    expect(sizeOf(wide)).toEqual([400, 200])
    for (const [width, height] of LIBRARY.map(sizeOf)) {
      expect(width).toBeGreaterThan(0)
      expect(height).toBeGreaterThan(0)
    }
  })

  it('tells the browser which image type a path holds', () => {
    expect(mimeOf('images/a.png')).toBe('image/png')
    expect(mimeOf('images/a.JPG')).toBe('image/jpeg')
    expect(mimeOf('images/a.jpeg')).toBe('image/jpeg')
    expect(mimeOf('images/a.webp')).toBe('image/webp')
    expect(mimeOf('ohne-endung')).toBe('image/png') // images the person uploaded get a name, not always a suffix
  })
})
