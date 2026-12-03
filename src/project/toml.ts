/**
 * Tiny TOML subset for project.toml: `# comments`, `[table]` headers (one level),
 * and `key = value` with string, integer, boolean or array-of-string values.
 * Anything else throws, so a hand-edited file never gets silently misread.
 */
export type TomlValue = string | number | boolean | string[]
export type TomlTable = Record<string, TomlValue>
export interface TomlDoc {
  root: TomlTable
  tables: Record<string, TomlTable>
}

function parseString(raw: string, line: number): string {
  const m = /^"((?:[^"\\]|\\.)*)"$/.exec(raw)
  if (!m) throw new Error(`project.toml, Zeile ${line}: Text muss in Anführungszeichen stehen`)
  return (m[1] as string).replace(/\\(["\\nt])/g, (_, c: string) => (c === 'n' ? '\n' : c === 't' ? '\t' : c))
}

function splitArray(inner: string): string[] {
  const parts: string[] = []
  let cur = ''
  let inStr = false
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i] as string
    if (ch === '"' && inner[i - 1] !== '\\') inStr = !inStr
    if (ch === ',' && !inStr) {
      parts.push(cur)
      cur = ''
    } else cur += ch
  }
  if (cur.trim() !== '') parts.push(cur)
  return parts.map((p) => p.trim())
}

function parseValue(raw: string, line: number): TomlValue {
  if (raw.startsWith('"')) return parseString(raw, line)
  if (raw === 'true') return true
  if (raw === 'false') return false
  if (/^-?\d+$/.test(raw)) return Number(raw)
  if (raw.startsWith('[') && raw.endsWith(']')) return splitArray(raw.slice(1, -1)).map((p) => parseString(p, line))
  throw new Error(`project.toml, Zeile ${line}: Wert nicht lesbar: ${raw}`)
}

/** Removes a trailing `# comment` that is not inside a string. */
function stripComment(text: string): string {
  let inStr = false
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"' && text[i - 1] !== '\\') inStr = !inStr
    if (text[i] === '#' && !inStr) return text.slice(0, i)
  }
  return text
}

export function parseToml(text: string): TomlDoc {
  const doc: TomlDoc = { root: {}, tables: {} }
  let target = doc.root
  text.split(/\r?\n/).forEach((rawLine, index) => {
    const line = stripComment(rawLine).trim()
    if (line === '') return
    const header = /^\[([A-Za-z0-9_-]+)\]$/.exec(line)
    if (header) {
      target = doc.tables[header[1] as string] = {}
      return
    }
    const kv = /^([A-Za-z0-9_-]+)\s*=\s*(.+)$/.exec(line)
    if (!kv) throw new Error(`project.toml, Zeile ${index + 1}: nicht lesbar`)
    target[kv[1] as string] = parseValue((kv[2] as string).trim(), index + 1)
  })
  return doc
}

function formatValue(value: TomlValue): string {
  if (Array.isArray(value)) return `[${value.map((v) => formatValue(v)).join(', ')}]`
  if (typeof value === 'string') return `"${value.replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\n').replace(/\t/g, '\\t')}"`
  return String(value)
}

export interface TomlEdit {
  /** `null`: the key sits at the top of the file, before the first `[table]`. */
  table: string | null
  key: string
  /** `null` removes the key. */
  value: TomlValue | null
}

/** One line with a new value, keeping the indentation and a trailing `# comment`. */
function replaceValue(line: string, value: TomlValue): string {
  const m = /^(\s*)([A-Za-z0-9_-]+)(\s*=\s*)(.*)$/.exec(line) as RegExpExecArray
  const rest = m[4] as string
  // everything from the spaces before a `#` on, so that the comment keeps its place
  const comment = rest.slice(stripComment(rest).replace(/\s+$/, '').length)
  return `${m[1]}${m[2]}${m[3]}${formatValue(value)}${comment}`
}

/**
 * Changes single keys of an existing document and leaves everything else as it stands: comments, the order of the
 * lines, keys and tables this editor does not know. A key that is missing is added to its table, an unknown table at
 * the end; `null` removes a key. What the document holds has to be parseable (the caller checks that).
 */
export function updateToml(text: string, edits: readonly TomlEdit[]): string {
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  const trailing = lines.at(-1) === ''
  if (trailing) lines.pop()

  // the ranges each section owns: the root before the first header, a table from its header to the next one
  const sections = new Map<string | null, { start: number; end: number }>()
  let name: string | null = null
  let start = 0
  lines.forEach((line, index) => {
    const header = /^\s*\[([A-Za-z0-9_-]+)\]\s*(?:#.*)?$/.exec(line)
    if (!header) return
    sections.set(name, { start, end: index })
    name = header[1] as string
    start = index
  })
  sections.set(name, { start, end: lines.length })

  const keyAt = (range: { start: number; end: number }, key: string) => {
    for (let i = range.start; i < range.end; i++) {
      const kv = /^\s*([A-Za-z0-9_-]+)\s*=/.exec(lines[i] as string)
      if (kv && kv[1] === key) return i
    }
    return -1
  }

  const removed = new Set<number>()
  let out: string[] = []
  const inserted: Array<{ at: number; line: string }> = []
  const appended: string[] = []
  for (const edit of edits) {
    const range = sections.get(edit.table)
    const at = range ? keyAt(range, edit.key) : -1
    if (at !== -1) {
      if (edit.value === null) removed.add(at)
      else lines[at] = replaceValue(lines[at] as string, edit.value)
      continue
    }
    if (edit.value === null) continue // nothing to remove
    if (!range && edit.table !== null) {
      if (appended.length === 0 && lines.length > 0) appended.push('')
      appended.push(`[${edit.table}]`, `${edit.key} = ${formatValue(edit.value)}`)
      continue
    }
    if (!range) {
      inserted.push({ at: 0, line: `${edit.key} = ${formatValue(edit.value)}` }) // no [table] yet: a root key
      continue
    }
    // the new key goes behind the last line of its section (the header itself when the table is empty)
    let last = range.start
    for (let i = range.start + 1; i < range.end; i++) if ((lines[i] as string).trim() !== '') last = i
    inserted.push({ at: last + 1, line: `${edit.key} = ${formatValue(edit.value)}` })
  }

  out = lines.filter((_, index) => !removed.has(index))
  // positions refer to the lines before the removals: count how many removed lines came before each insertion
  inserted
    .sort((a, b) => b.at - a.at)
    .forEach(({ at, line }) => out.splice(at - [...removed].filter((index) => index < at).length, 0, line))
  return [...out, ...appended].join(eol) + (trailing ? eol : '')
}

export function stringifyToml(doc: TomlDoc): string {
  const block = (table: TomlTable) => Object.entries(table).map(([k, v]) => `${k} = ${formatValue(v)}\n`).join('')
  let out = block(doc.root)
  for (const [name, table] of Object.entries(doc.tables)) out += `${out ? '\n' : ''}[${name}]\n${block(table)}`
  return out
}
