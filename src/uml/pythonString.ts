/** A Python string literal that can also be embedded verbatim in a CodeMirror snippet. */
export function pythonString(value: string): string {
  return JSON.stringify(value).replace(/[#$](?=\{)/g, (char) => char === '$' ? '\\x24' : '\\x23')
}

/** Decode a literal decorator argument, leaving expressions and bytes out of the comparison. */
export function pythonStringValue(source: string): string | undefined {
  const match = /^([rRuU]?)("""|'''|"|')([\s\S]*)\2$/.exec(source)
  if (!match) return undefined
  const value = match[3]!
  if (match[1]?.toLowerCase() === 'r') return value

  const escapes: Record<string, string> = {
    a: '\x07', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v',
    '\\': '\\', "'": "'", '"': '"', '\n': '', '\r\n': '',
  }
  let unresolved = false
  const decoded = value.replace(/\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8}|N\{[^}]*\}|[0-7]{1,3}|\r\n|[\s\S])/g, (original, escaped: string) => {
    if (Object.hasOwn(escapes, escaped)) return escapes[escaped]!
    if (/^[0-7]/.test(escaped)) return String.fromCodePoint(Number.parseInt(escaped, 8))
    if (escaped.startsWith('N{')) unresolved = true
    if (escaped.length > 1 && /^[xuU]/.test(escaped)) {
      const codePoint = Number.parseInt(escaped.slice(1), 16)
      if (codePoint <= 0x10ffff) return String.fromCodePoint(codePoint)
    }
    return original
  })
  return unresolved ? undefined : decoded
}
