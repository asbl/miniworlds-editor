import { describe, expect, it } from 'vitest'
import { decodeText, encodeText } from './encoding'

/** What an old Windows editor wrote for "Grüße": Latin-1/Windows-1252 bytes. */
const ansi = new Uint8Array([0x47, 0x72, 0xfc, 0xdf, 0x65, 0x0a])

describe('text of an imported project', () => {
  it('reads UTF-8 as it is', () => {
    expect(decodeText(encodeText('print("Grüße")\n'))).toEqual({ text: 'print("Grüße")\n', legacy: false })
  })

  it('decodes a file from an old Windows editor instead of leaving replacement characters', () => {
    expect(decodeText(ansi)).toEqual({ text: 'Grüße\n', legacy: true })
  })

  it('reads an empty file', () => {
    expect(decodeText(new Uint8Array())).toEqual({ text: '', legacy: false })
  })

  it('writes text as UTF-8, so that a second read finds a plain UTF-8 file', () => {
    const converted = decodeText(ansi)
    expect(decodeText(encodeText(converted.text))).toEqual({ text: 'Grüße\n', legacy: false })
  })

  it('keeps a byte order mark out of the first line', () => {
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, 0x41])
    expect(decodeText(withBom)).toEqual({ text: 'A', legacy: false })
  })
})
