import type { Lang } from '../i18n'
import type { ClassModel } from '../uml/model'
import { apiDocsDe } from './docs.de'

/** miniworlds' `tools.api_index.build_index()`: per public class the members it defines itself. */
export interface ApiMember {
  name: string
  kind: 'method' | 'property'
  /** Methods: `(distance=1)`, without `self`. */
  signature?: string
  doc: string
}
export interface ApiClass {
  base: string | null
  kind: 'actor' | 'world'
  /** Dotted path of the class (`miniworlds.actors.actor.Actor`), the anchor prefix of the manual. */
  qualname?: string
  members: ApiMember[]
}
export interface ApiIndex {
  classes: Record<string, ApiClass>
}

export function parseIndex(json: string): ApiIndex | null {
  try {
    const raw = JSON.parse(json) as { classes?: Record<string, ApiClass> }
    return raw && typeof raw.classes === 'object' && raw.classes ? { classes: raw.classes } : null
  } catch {
    return null
  }
}

/** The leading type hint the engine puts in property docstrings: `float: …`, `tuple[float, float]: …`. */
const TYPE_PREFIX = /^([A-Za-z_][\w.[\], |]*):\s+/

/** The engine documents in English; show the German line when the editor is German, with the type hint kept. */
export function translateDoc(doc: string, lang: Lang): string {
  if (!doc || lang !== 'de') return doc
  const normalized = doc.replace(/\s+/g, ' ').trim()
  const direct = apiDocsDe[normalized]
  if (direct) return direct
  const prefix = TYPE_PREFIX.exec(normalized)
  if (!prefix) return doc
  const translated = apiDocsDe[normalized.slice(prefix[0].length)]
  return translated ? `${prefix[1]}: ${translated}` : doc
}

/**
 * How many of the engine's doc lines have a German line. The rest fall back to English without saying so, which is
 * fine for a pupil and a blind spot for whoever maintains `docs.de.ts` — the report names the numbers.
 */
export function docCoverage(index: ApiIndex): { total: number; german: number } {
  let total = 0
  let german = 0
  for (const info of Object.values(index.classes)) {
    for (const member of info.members) {
      if (!member.doc) continue
      total++
      if (translateDoc(member.doc, 'de') !== member.doc) german++
    }
  }
  return { total, german }
}

/** The class and its public bases, nearest first: Circle → Shape → Actor. */
export function chainOf(index: ApiIndex, name: string): string[] {
  const out: string[] = []
  let current: string | null = name
  while (current && index.classes[current] && !out.includes(current)) {
    out.push(current)
    current = (index.classes[current] as ApiClass).base
  }
  return out
}

/** Which engine class the class the cursor is in builds on: follows the pupil's own classes down to the engine. */
export function engineBaseOf(model: ClassModel | null, index: ApiIndex, userClass: string | null): string | null {
  if (!userClass) return null
  const seen = new Set<string>()
  let name: string | null = userClass
  while (name && !seen.has(name)) {
    seen.add(name)
    const info = model?.classes.find((c) => c.name === name)
    if (!info) return index.classes[name] ? name : (model?.libraries.find((l) => l.name === name)?.base ?? null)
    const next: string | undefined = info.bases.find((b) => index.classes[b] || model?.classes.some((c) => c.name === b) || model?.libraries.some((l) => l.name === b))
    if (!next) return null
    name = next
  }
  return null
}

/** The engine classes the project actually uses: the bases of its classes and the classes of the objects it creates. */
export function usedClassesOf(index: ApiIndex, model: ClassModel | null, objects: readonly { typeName: string }[]): string[] {
  const used = new Set<string>()
  const add = (name: string | null | undefined) => {
    if (name && index.classes[name]) used.add(name)
  }
  for (const cls of model?.classes ?? []) for (const base of cls.bases) add(base)
  for (const library of model?.libraries ?? []) add(library.name)
  for (const object of objects) add(object.typeName)
  return [...used].sort()
}

export interface Row {
  from: string
  member: ApiMember
}

/** Members of the chain (own ones first, then inherited), filtered by a search text in the name or the doc line. */
export function membersOf(index: ApiIndex, chain: string[], query: string, docOf: (member: ApiMember) => string = (member) => member.doc): Row[] {
  const needle = query.trim().toLowerCase()
  const seen = new Set<string>()
  const rows: Row[] = []
  for (const cls of chain) {
    for (const member of index.classes[cls]?.members ?? []) {
      if (seen.has(member.name)) continue
      seen.add(member.name)
      if (needle && !member.name.toLowerCase().includes(needle) && !docOf(member).toLowerCase().includes(needle)) continue
      rows.push({ from: cls, member })
    }
  }
  return rows
}

/** The parameters of a signature `(a, b=1, *args)`: name and whether a value is required. */
export function parseSignature(signature: string | undefined): { name: string; required: boolean }[] {
  if (!signature) return []
  const inner = signature.trim().replace(/^\(/, '').replace(/\)$/, '')
  const parts: string[] = []
  let depth = 0
  let start = 0
  for (let i = 0; i < inner.length; i++) {
    const c = inner[i]
    if ('([{'.includes(c as string)) depth++
    else if (')]}'.includes(c as string)) depth--
    else if (c === ',' && depth === 0) {
      parts.push(inner.slice(start, i))
      start = i + 1
    }
  }
  parts.push(inner.slice(start))
  return parts
    .map((p) => p.trim())
    .filter((p) => p && !p.startsWith('*'))
    .map((p) => ({ name: (p.split('=')[0] as string).trim(), required: !p.includes('=') }))
}

/** What a click on "insert" puts into the code, in CodeMirror's snippet syntax (Tab jumps between the fields). */
export function snippetFor(member: ApiMember): string {
  if (member.kind === 'property') return `self.${member.name}`
  const required = parseSignature(member.signature).filter((p) => p.required)
  const fields = required.map((p, i) => `\${${i + 1}:${p.name}}`).join(', ')
  return `self.${member.name}(${fields})`
}

/** The line a pupil reads: `move(distance=1)`. */
export const labelOf = (member: ApiMember): string => (member.kind === 'property' ? member.name : `${member.name}${member.signature ?? '()'}`)
