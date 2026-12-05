import { describe, expect, it } from 'vitest'
import { pythonString, pythonStringValue } from './pythonString'

describe('pythonString', () => {
  it('writes a Python string literal that JSON can express', () => {
    expect(pythonString('Hallo')).toBe('"Hallo"')
    expect(pythonString('er sagte "hi"')).toBe('"er sagte \\"hi\\""')
    expect(pythonString('Zeile1\nZeile2')).toBe('"Zeile1\\nZeile2"')
    expect(pythonString('ä')).toBe('"ä"')
  })

  it('escapes the snippet syntax, so a text cannot become a code field', () => {
    // CodeMirror snippets read `${1:x}` and `#{…}`; a decorator argument must stay text
    expect(pythonString('${1:name}')).toBe('"\\x24{1:name}"')
    expect(pythonString('#{x}')).toBe('"\\x23{x}"')
    expect(pythonString('# und $ ohne Klammer')).toBe('"# und $ ohne Klammer"')
  })
})

describe('pythonStringValue', () => {
  it('reads the value of a plain, quoted or triple-quoted literal', () => {
    expect(pythonStringValue('"Hallo"')).toBe('Hallo')
    expect(pythonStringValue("'Hallo'")).toBe('Hallo')
    expect(pythonStringValue('"""Hallo"""')).toBe('Hallo')
    expect(pythonStringValue("'''Hallo'''")).toBe('Hallo')
    expect(pythonString(pythonStringValue('"Moin"') as string)).toBe('"Moin"')
  })

  it('resolves the escapes the engine writes', () => {
    expect(pythonStringValue('"Zeile\\nZeile"')).toBe('Zeile\nZeile')
    expect(pythonStringValue('"\\tTab"')).toBe('\tTab')
    expect(pythonStringValue('"\\x41"')).toBe('A')
    expect(pythonStringValue('"\\u00e4"')).toBe('ä')
    expect(pythonStringValue('"\\101"')).toBe('A') // octal
    expect(pythonStringValue('"\\\\"')).toBe('\\')
    expect(pythonStringValue('"a\\\nb"')).toBe('ab') // a backslash at the end of a line joins
  })

  it('keeps a raw string raw', () => {
    expect(pythonStringValue('r"a\\nb"')).toBe('a\\nb')
    expect(pythonStringValue('R"a\\\\b"')).toBe('a\\\\b')
  })

  it('leaves out what is not a plain string literal', () => {
    expect(pythonStringValue('Hallo')).toBeUndefined() // no quotes
    expect(pythonStringValue('b"Hallo"')).toBeUndefined() // bytes
    expect(pythonStringValue('f"{x}"')).toBeUndefined() // f-string
    expect(pythonStringValue('"offen')).toBeUndefined()
    expect(pythonStringValue("'gemischt\"")).toBeUndefined()
    expect(pythonStringValue('"\\N{SNOWMAN}"')).toBeUndefined() // a Unicode name cannot be checked here
  })
})
