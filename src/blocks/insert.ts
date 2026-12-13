import { parser } from '@lezer/python'
import type { SyntaxNode } from '@lezer/common'
import { moduleRegistrationAnchor, objectTargets, parseObjects, registrationAnchor, visibleSensorTargets, worldStart, type ModelObject, type ObjectKindOf, type Registration } from '../uml/objects'
import { pythonString } from '../uml/pythonString'

export interface Block {
  id: string
  group: 'move' | 'input' | 'collide' | 'flow' | 'world'
  /** `statement` goes into the code at the cursor; `method` is a whole method and goes to the end of the class. */
  kind: 'statement' | 'method'
  imports?: string[]
  /** CodeMirror snippet syntax: `${1:default}` fields, Tab jumps to the next. */
  code: string
  /** Objects-first: attach a handler with a message or sensor decorator instead of plain `@object.register`. */
  registration?: Registration
}

export const GROUPS: Block['group'][] = ['move', 'input', 'collide', 'flow', 'world']

/** Code of a block as a pupil reads it: the field defaults, no `${…}` markers. */
export const preview = (code: string) => code.replace(/\$\{\d+:([^}]*)\}/g, '$1').replace(/\$\{\d+\}/g, '…')

/**
 * Where a block goes: replace `from`…`to` with `insert` (line breaks and indentation only), then start the snippet at
 * the end of that text. The snippet's further lines pick up the indentation of the line it starts in.
 */
export interface Anchor {
  from: number
  to: number
  insert: string
}

const leading = (line: string) => /^[ \t]*/.exec(line)![0]
const INDENT = '    '

/** Indentation for a new line below `line`: the same, one level deeper after a line that ends with ":". */
const below = (line: string) => leading(line) + (line.trimEnd().endsWith(':') ? INDENT : '')

/**
 * A statement block goes onto the cursor's line when that line is blank (indented like the code above it), otherwise onto
 * a new line below it, indented like it (one level deeper after a line that ends with ":").
 */
export function statementAnchor(doc: string, cursor: number): Anchor {
  const start = doc.lastIndexOf('\n', cursor - 1) + 1
  const nl = doc.indexOf('\n', cursor)
  const end = nl === -1 ? doc.length : nl
  const line = doc.slice(start, end)
  if (line.trim() !== '') return { from: end, to: end, insert: '\n' + below(line) }
  if (line.length > 0) return { from: start, to: end, insert: line } // an indented blank line keeps its indentation
  const lines = doc.slice(0, Math.max(0, start - 1)).split('\n')
  const previous = start === 0 ? undefined : [...lines].reverse().find((l) => l.trim() !== '')
  return { from: start, to: end, insert: previous === undefined ? '' : below(previous) }
}

/** Check the scope where the new statement will actually land, including blank lines and def headers. */
export function hasSelf(doc: string, anchor: Anchor): boolean {
  const at = anchor.from + anchor.insert.length
  const source = doc.slice(0, anchor.from) + anchor.insert + '__block__' + doc.slice(anchor.to)
  for (let node: SyntaxNode | null = parser.parse(source).resolveInner(at, 1); node; node = node.parent) {
    if (node.name === 'ClassDefinition') return false
    if (node.name === 'FunctionDefinition') {
      const params = node.getChild('ParamList')
      if (params?.getChildren('VariableName').some((p) => source.slice(p.from, p.to) === 'self')) return true
    }
  }
  return false
}

export interface RegisterTarget {
  name: string
  className: string
}

/** `@name.register`, `@name.register_message("…")` or `@name.register_sensor(target)`. */
export function handlerDecorator(name: string, registration?: Registration): string {
  const decorator = registration?.decorator ?? 'register'
  if (decorator === 'register') return `@${name}.register`
  const argument = registration?.argument ?? ''
  if (decorator === 'register_message') return `@${name}.register_message(${pythonString(argument)})`
  return `@${name}.register_sensor(${argument})`
}

/** Top-level instances available before the world's blocking run() call. No Python worker required. */
export function registrationSite(doc: string): { targets: RegisterTarget[]; anchor: Anchor } {
  const objects = parseObjects(doc)
  const anchor = moduleRegistrationAnchor(doc, worldStart(doc, objects))
  const targets = objects
    .filter((object) => object.topLevel && (object.assignFrom ?? Infinity) < anchor.from)
    .map(({ name, className }) => ({ name, className }))
  return { targets, anchor }
}

export function sensorTargets(doc: string, object: ModelObject, objects: ModelObject[], kindOf?: ObjectKindOf): string[] {
  const site = registrationAnchor(doc, object, worldStart(doc, objects, kindOf))
  return site ? visibleSensorTargets(doc, objects, object, site.from) : []
}

/**
 * A registered handler stays at module level, after its object exists and before run(). Objects created inside a
 * function or loop get their handler right after the assignment, at the same indentation.
 */
export function registeredBlock(
  doc: string,
  block: Block,
  target: string,
  kindOf?: ObjectKindOf,
): { anchor: Anchor; code: string } | null {
  if (block.kind !== 'method') return null
  const objects = parseObjects(doc, '', kindOf)
  // The objects panel passes `name@line`; after an edit above the object that line may be stale, so fall back to the
  // name. Prefer a real actor/world over a same-named non-object (e.g. `HTTPServer` in another scope).
  const name = target.split('@')[0] as string
  const candidates = objects.filter((o) => o.name === name)
  const eligible = candidates.filter((o) => o.kind !== 'other')
  const object = candidates.find((o) => o.id === target) ?? (eligible.length === 1 ? eligible[0] : undefined)
  if (!object || object.kind === 'other') return null
  const anchor = registrationAnchor(doc, object, worldStart(doc, objects, kindOf))
  if (!anchor) return null
  if (block.registration?.decorator === 'register_sensor' &&
      !visibleSensorTargets(doc, objects, object, anchor.from).includes(block.registration.argument ?? '')) {
    return null
  }
  const decorator = handlerDecorator(object.name, block.registration)
  return { anchor, code: `${decorator}\n${block.code}${anchor.suffix}` }
}

/**
 * A method block goes to the end of the class the cursor is in (after its last non-blank line), after a blank line,
 * one level deep. Null when the cursor is not inside a class.
 */
export function methodAnchor(doc: string, cursor: number): Anchor | null {
  const lines = doc.split('\n')
  const starts: number[] = []
  let offset = 0
  for (const line of lines) {
    starts.push(offset)
    offset += line.length + 1
  }
  const at = Math.max(0, starts.findLastIndex((s) => s <= cursor))
  const here = lines[at] as string
  if (here.trim() !== '' && leading(here) === '' && !/^class\s/.test(here)) return null // the cursor is on a top-level statement
  let classLine = -1
  for (let i = at; i >= 0; i--) {
    const l = lines[i] as string
    if (/^class\s/.test(l)) {
      classLine = i
      break
    }
    if (i < at && l.trim() !== '' && leading(l) === '') return null // a top-level statement in between: not in a class
  }
  if (classLine === -1) return null
  let last = classLine
  for (let i = classLine + 1; i < lines.length; i++) {
    const l = lines[i] as string
    if (l.trim() === '') continue
    if (leading(l) === '') break
    last = i
  }
  const end = starts[last]! + (lines[last] as string).length
  return { from: end, to: end, insert: '\n\n' + INDENT }
}

/** What a block still needs at the cursor's place: `ok`, a method with `self`, or a place to attach a method. */
export type BlockState = 'ok' | 'noSelf' | 'noTarget'

/**
 * How every block fits the cursor's place, before anything is inserted. The anchor is the same for all statements and
 * a class in reach is the same for all methods, so both questions are answered once per call, not once per block.
 * The answer is advice for the overview, not the guard: `insertBlock` checks again when the click happens.
 */
export function blockStates(doc: string, cursor: number, blocks: readonly Block[], kindOf?: ObjectKindOf): Map<string, BlockState> {
  const selfHere = hasSelf(doc, statementAnchor(doc, cursor))
  const methodHere = methodAnchor(doc, cursor) !== null || objectTargets(doc, kindOf).length > 0
  const stateOf = (block: Block): BlockState => {
    if (block.kind === 'statement') return /\bself\b/.test(block.code) && !selfHere ? 'noSelf' : 'ok'
    return methodHere ? 'ok' : 'noTarget'
  }
  return new Map(blocks.map((block) => [block.id, stateOf(block)] as const))
}

/** The `import x` lines still missing and where they go: after the file's last leading import, else at the very top. */
export function importChange(doc: string, modules: readonly string[] | undefined): { from: number; insert: string } | null {
  const missing = (modules ?? []).filter((m) => !new RegExp(`^\\s*(import\\s+${m}\\b|from\\s+${m}\\b)`, 'm').test(doc))
  if (missing.length === 0) return null
  const text = missing.map((m) => `import ${m}\n`).join('')
  let after = 0
  let offset = 0
  for (const line of doc.split('\n')) {
    const next = offset + line.length + 1
    if (/^(import|from)\s/.test(line)) after = Math.min(next, doc.length)
    else if (line.trim() !== '' && !line.startsWith('#')) break
    offset = next
  }
  const lineBreak = after > 0 && !doc.slice(0, after).endsWith('\n') ? '\n' : ''
  return { from: after, insert: lineBreak + text }
}
