/**
 * Text files of an imported project. Pupils' files are UTF-8 today, but a program that went through an old Windows editor
 * (Notepad's "ANSI") is Windows-1252. Python then refuses it ("Non-UTF-8 code starting with …") and the editor shows
 * replacement characters that a save would make permanent — so the import decodes such a file and offers to store it as UTF-8.
 */

/** Windows-1252 is a superset of Latin-1 and what those old editors wrote; every current browser can decode it. */
const LEGACY = 'windows-1252'

export interface DecodedText {
  text: string
  /** True when the bytes were not UTF-8 and the text comes from Windows-1252. */
  legacy: boolean
}

/** The file's text: UTF-8 when possible, otherwise Windows-1252 (never a replacement character party). */
export function decodeText(bytes: Uint8Array): DecodedText {
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), legacy: false }
  } catch {
    return { text: decodeLegacy(bytes), legacy: true }
  }
}

function decodeLegacy(bytes: Uint8Array): string {
  try {
    return new TextDecoder(LEGACY).decode(bytes)
  } catch {
    // no legacy encodings compiled in (some stripped runtimes): the replacement characters stay, the hint still helps
    return new TextDecoder().decode(bytes)
  }
}

/** Bytes of a text file, written by the editor as UTF-8. */
export function encodeText(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}
