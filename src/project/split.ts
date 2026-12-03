import { parser } from '@lezer/python'
import type { SyntaxNode } from '@lezer/common'
import { CLASS_DIR, classNameProblem, classPath, importLine } from './classes'
import { ENTRY_DEFAULT } from './manifest'

/**
 * Splitting a pupil's single-file program into "one class per file" (`docs/klassen-split.md`).
 *
 * The original rules come from `scripts/split_scenarios.py`. Here we also preserve the start file’s execution order:
 * eligible top-level classes of the start file become `classes/<Name>.py` with the imports and the other own classes it uses;
 * the start file keeps everything else and imports every class, because the Miniworlds view only sees loaded classes.
 * A class that cannot be moved safely stays where it is and is reported with its reason — nothing is guessed and no code
 * is lost.
 *
 * Pure function: no filesystem, no interpreter, no browser. `@lezer/python` is already a dependency (see `renameClass.ts`),
 * so this works while Python is still loading and does not depend on the miniworlds version.
 */

export type SplitReason =
  /** Uses something on module level that is neither a class nor an import (a constant, a helper function, an instance). */
  | 'module-level'
  /** Needs a class that stays in the start file. */
  | 'dependency'
  | 'order'
  | 'dynamic'
  /** Two classes need each other; separate modules would import each other (ImportError at start). */
  | 'cycle'
  /** Not on the top level of the file (inside `if`, `try`, a function or another class). */
  | 'nested'
  /** The same class name is defined more than once. */
  | 'duplicate'
  /** Not usable as a file name and import name. */
  | 'name'
  /** `classes/<Name>.py` already exists. */
  | 'existing-file'
  /** The start file does not parse. */
  | 'syntax'
  /** There is no start file. */
  | 'missing'

export interface SplitMove {
  name: string
  from: string
  to: string
}

export interface SplitStayed {
  name: string
  from: string
  reason: SplitReason
  /** The name that caused it (a module-level name, the class it depends on, the path of a cycle). */
  detail?: string
}

export interface SplitResult {
  ok: boolean
  /** Complete new content, path → text: the start file and `classes/<Name>.py` for every class that moves. Empty if !ok. */
  files: Record<string, string>
  moved: SplitMove[]
  stayed: SplitStayed[]
  /** Why nothing was written (only when !ok); also part of `stayed` when a single class is affected. */
  problems: SplitStayed[]
}

export interface SplitOptions {
  /** The file whose classes move; the project's start file. */
  entry?: string
  /** Paths occupied in the workspace, including non-text files and directories. */
  occupied?: readonly string[]
}

interface TopNode {
  name: string
  from: number
  to: number
  node: SyntaxNode
}

interface ImportInfo {
  from: number
  text: string
  /** Names the statement binds, e.g. `mw`, `ri`. A wildcard import has none and is always copied. */
  aliases: string[]
  wildcard: boolean
  future: boolean
  relative: boolean
}

interface ClassInfo {
  name: string
  /** The class alone or, when decorated, the decorated statement (the decorator belongs to it). */
  spanFrom: number
  spanTo: number
  /** Names of the own classes this one uses, itself excluded. */
  uses: Set<string>
  reason?: SplitReason
  detail?: string
}

/** The direct children of a node. */
function children(node: SyntaxNode): SyntaxNode[] {
  const out: SyntaxNode[] = []
  for (let child = node.firstChild; child; child = child.nextSibling) out.push(child)
  return out
}

/** Every node in the subtree of `node`, `node` itself excluded, in document order. */
function descendants(node: SyntaxNode): SyntaxNode[] {
  const out: SyntaxNode[] = []
  const cursor = node.cursor()
  if (!cursor.firstChild()) return out
  do {
    // a cursor walks on past the end of its subtree: stop at the boundary
    if (cursor.from > node.to || (cursor.from === node.to && !cursor.type.isError)) break
    out.push(cursor.node)
  } while (cursor.next())
  return out
}

const text = (source: string, node: { from: number; to: number }) => source.slice(node.from, node.to)

function hasError(node: SyntaxNode): boolean {
  return node.type.isError || descendants(node).some((n) => n.type.isError)
}

/** `import a, b as c` / `from x.y import z, w as v`: what the statement binds, and whether it is a wildcard. */
function importAliases(node: SyntaxNode, source: string): { aliases: string[]; wildcard: boolean; future: boolean; relative: boolean } {
  const kids = children(node)
  const at = kids.findIndex((k) => k.name === 'import')
  if (at === -1) return { aliases: [], wildcard: false, future: false, relative: false }
  const path = kids.slice(0, at).filter((k) => k.name === 'VariableName').map((k) => text(source, k))
  const future = kids[0]?.name === 'from' && path[0] === '__future__'
  const relative = /^from\s+\./.test(text(source, node))
  const aliases: string[] = []
  let wildcard = false
  let item: SyntaxNode[] = []
  const flush = () => {
    if (item.length === 0) return
    if (item[0]?.name === '*') wildcard = true
    const as = item.findIndex((k) => k.name === 'as')
    const bound = as === -1 ? item.find((k) => k.name === 'VariableName') : item.slice(as + 1).find((k) => k.name === 'VariableName')
    // `import a.b` binds `a`; the module path after the first name is not a name of its own
    const name = bound ? text(source, bound) : undefined
    if (name) aliases.push(name)
    else if (as === -1 && item[0]?.name === 'VariableName') aliases.push(text(source, item[0]).split('.')[0] as string)
    item = []
  }
  for (const kid of kids.slice(at + 1)) {
    if (kid.name === ',') flush()
    else item.push(kid)
  }
  flush()
  return { aliases, wildcard, future, relative }
}

/** Possible module bindings, including assignments and imports inside module-level blocks. */
function moduleNames(top: readonly TopNode[], source: string): Set<string> {
  const names = new Set<string>()
  const addTarget = (node: SyntaxNode) => {
    if (node.name === 'VariableName') names.add(text(source, node))
    else if (['TupleExpression', 'ArrayExpression', 'ParenthesizedExpression'].includes(node.name))
      for (const child of children(node)) addTarget(child)
  }
  const visit = (node: SyntaxNode, nested: boolean) => {
    const kids = children(node)
    switch (node.name) {
      case 'ClassDefinition':
      case 'FunctionDefinition': {
        const name = kids.find((k) => k.name === 'VariableName')
        if (name && (nested || node.name === 'FunctionDefinition')) addTarget(name)
        return
      }
      case 'ImportStatement':
        if (nested) for (const name of importAliases(node, source).aliases) names.add(name)
        return
      case 'AssignStatement':
        // Each assignment can have several targets, including a = b = value.
        for (let i = 1; i < kids.length; i++) {
          const kid = kids[i]!
          if (kid.name === 'AssignOp' || kid.name === 'TypeDef') addTarget(kids[i - 1]!)
        }
        break
      case 'UpdateStatement':
      case 'CapturePattern':
      case 'NamedExpression':
        if (kids[0]) addTarget(kids[0])
        break
      case 'TypeDefinition':
        if (kids[1]) addTarget(kids[1])
        return
      case 'ForStatement':
        for (const kid of kids) {
          if (kid.name === 'in') break
          addTarget(kid)
        }
        break
      case 'DeleteStatement':
        for (const kid of kids) addTarget(kid)
        return
    }
    for (let i = 0; i < kids.length; i++) {
      const kid = kids[i]!
      if (kid.name === 'as' && kids[i + 1]) addTarget(kids[i + 1]!)
      if (kid.name !== 'Decorator' && kid.name !== 'LambdaExpression') visit(kid, nested || kid.name === 'Body' || node.name === 'StatementGroup')
    }
  }
  for (const statement of top) {
    visit(statement.node, false)
    for (const node of descendants(statement.node)) {
      if (node.name === 'ScopeStatement' && node.getChild('global')) {
        for (const name of node.getChildren('VariableName')) addTarget(name)
      }
    }
  }
  return names
}

/** Cycles among the classes that would move: separate modules cannot import each other. */
function cycles(graph: Map<string, Set<string>>): string[][] {
  const found: string[][] = []
  const index = new Map<string, number>()
  const low = new Map<string, number>()
  const onStack = new Set<string>()
  const stack: string[] = []
  let next = 0
  const strong = (v: string) => {
    index.set(v, next)
    low.set(v, next)
    next++
    stack.push(v)
    onStack.add(v)
    for (const w of graph.get(v) ?? []) {
      if (!index.has(w)) {
        strong(w)
        low.set(v, Math.min(low.get(v) as number, low.get(w) as number))
      } else if (onStack.has(w)) low.set(v, Math.min(low.get(v) as number, index.get(w) as number))
    }
    if (low.get(v) !== index.get(v)) return
    const group: string[] = []
    let member: string
    do {
      member = stack.pop() as string
      onStack.delete(member)
      group.push(member)
    } while (member !== v)
    // a class that refers to itself is fine: its own module defines it
    if (group.length > 1) found.push(group.reverse())
  }
  for (const v of graph.keys()) if (!index.has(v)) strong(v)
  return found
}

// These names depend on the class's original module namespace or can access it dynamically.
const MODULE_CONTEXT = new Set(['globals', 'vars', 'exec', 'eval', '__name__', '__file__', '__package__', '__spec__', '__loader__', '__builtins__', '__annotations__', '__module__'])

/**
 * Splits the start file into `classes/<Name>.py` plus a start file that imports them.
 * `texts` maps every path of the project's Python files to its content; only the start file is changed.
 */
export function splitClasses(texts: Record<string, string>, options: SplitOptions = {}): SplitResult {
  const entry = options.entry ?? ENTRY_DEFAULT
  const source = texts[entry]
  const failed = (reason: SplitReason, detail?: string): SplitResult => ({
    ok: false,
    files: {},
    moved: [],
    stayed: [],
    problems: [{ name: '', from: entry, reason, detail }],
  })
  if (typeof source === 'string' && source.trim() === '') return { ok: true, files: {}, moved: [], stayed: [], problems: [] }
  if (source === undefined) return failed('missing')

  const tree = parser.parse(source)
  if (hasError(tree.topNode)) return failed('syntax')

  const top: TopNode[] = children(tree.topNode).map((node) => ({ name: node.name, from: node.from, to: node.to, node }))

  const imports: ImportInfo[] = []
  for (const node of top) {
    if (node.name !== 'ImportStatement') continue
    imports.push({ from: node.from, text: text(source, node), ...importAliases(node.node, source) })
  }

  // own classes, in the order they appear; decorated ones count as one block with their decorators
  const declared: { name: string; from: number; to: number; node: SyntaxNode }[] = []
  for (const node of top) {
    let definition: SyntaxNode | null = null
    if (node.name === 'ClassDefinition') definition = node.node
    else if (node.name === 'DecoratedStatement') definition = children(node.node).find((k) => k.name === 'ClassDefinition') ?? null
    if (!definition) continue
    const nameNode = children(definition).find((k) => k.name === 'VariableName')
    if (!nameNode) continue
    declared.push({ name: text(source, nameNode), from: node.from, to: node.to, node: node.node })
  }
  // a name defined twice keeps the meaning of the last definition: both stay, so nothing changes
  const counts = new Map<string, number>()
  for (const c of declared) counts.set(c.name, (counts.get(c.name) ?? 0) + 1)

  const definitions = new Set(declared.map((c) => c.node.getChild('ClassDefinition')?.from ?? c.from))
  const nested = descendants(tree.topNode).filter((node) => node.name === 'ClassDefinition' && !definitions.has(node.from))

  const bound = moduleNames(top, source)
  const localSet = new Set(declared.map((d) => d.name))
  const classes: ClassInfo[] = declared.map((c) => {
    const nodes = descendants(c.node)
    const used = new Set(nodes.filter((n) => n.name === 'VariableName').map((n) => text(source, n)))
    // Keep ambiguous references. A name local to one method can be global in another.
    const info: ClassInfo = { name: c.name, spanFrom: c.from, spanTo: c.to, uses: used }
    const problem = classNameProblem(c.name)
    if ((counts.get(c.name) ?? 0) > 1) {
      info.reason = 'duplicate'
    } else if (problem) {
      info.reason = 'name'
      info.detail = problem
    } else if (Object.hasOwn(texts, CLASS_DIR + '.py') || options.occupied?.includes(CLASS_DIR)) {
      info.reason = 'existing-file'
      info.detail = CLASS_DIR
    } else if (Object.hasOwn(texts, classPath(c.name)) || options.occupied?.includes(classPath(c.name))) {
      info.reason = 'existing-file'
      info.detail = classPath(c.name)
    } else {
      const local = [...used].find((name) => bound.has(name))
      const context = nodes.some((n) => n.name === 'ScopeStatement' && n.getChild('global'))
        ? 'global'
        : [...used].find((name) => MODULE_CONTEXT.has(name))
      const relevant = imports.filter((i) => i.wildcard || i.aliases.some((name) => used.has(name)))
      const ambiguous = relevant.find((i, index) => i.relative || relevant.slice(0, index).some((other) =>
        i.aliases.some((name) => used.has(name) && other.aliases.includes(name))))
      const later = relevant.find((i) => i.from > c.from)
      const collision = relevant.find((i) => i.aliases.some((name) => localSet.has(name) && used.has(name)))
      if (local && context !== 'global') {
        info.reason = 'module-level'
        info.detail = local
      } else if (context || ambiguous || collision) {
        info.reason = 'dynamic'
        info.detail = context ?? (ambiguous ?? collision)?.text
      } else if (later) {
        info.reason = 'order'
        info.detail = later.text
      }
    }
    return info
  })

  const dependencies = new Map<string, Set<string>>()
  for (const c of classes) dependencies.set(c.name, new Set([...c.uses].filter((n) => localSet.has(n) && n !== c.name)))

  // a class that needs a class staying here stays too, and so on
  const propagate = () => {
    for (let changed = true; changed; ) {
      changed = false
      for (const c of classes) {
        if (c.reason) continue
        for (const dep of dependencies.get(c.name) ?? []) {
          const other = classes.find((x) => x.name === dep)
          if (other?.reason) {
            c.reason = 'dependency'
            c.detail = dep
            changed = true
            break
          }
        }
      }
    }
  }
  propagate()

  const open = new Map<string, Set<string>>()
  for (const c of classes) if (!c.reason) open.set(c.name, new Set([...(dependencies.get(c.name) ?? [])].filter((d) => !classes.find((x) => x.name === d)?.reason)))
  for (const group of cycles(open)) {
    const path = [...group, group[0] as string].join(' → ')
    for (const name of group) {
      const c = classes.find((x) => x.name === name)
      if (c && !c.reason) {
        c.reason = 'cycle'
        c.detail = path
      }
    }
  }
  for (const c of classes) {
    if (c.reason) continue
    const later = classes.find((other) => other.spanFrom > c.spanFrom && dependencies.get(c.name)?.has(other.name))
    if (later) {
      c.reason = 'order'
      c.detail = later.name
    }
  }
  propagate()

  const moves = classes.filter((c) => !c.reason)
  const stayed: SplitStayed[] = [
    ...nested.flatMap((node): SplitStayed[] => {
      if (moves.some((c) => c.spanFrom <= node.from && c.spanTo >= node.to)) return []
      const name = node.getChild('VariableName')
      return name ? [{ name: text(source, name), from: entry, reason: 'nested' }] : []
    }),
    ...classes.filter((c) => c.reason).map((c) => ({ name: c.name, from: entry, reason: c.reason as SplitReason, ...(c.detail ? { detail: c.detail } : {}) })),
  ]
  if (moves.length === 0) return { ok: true, files: {}, moved: [], stayed, problems: [] }

  const files: Record<string, string> = {}
  let entryText = ''
  let at = 0
  for (const c of moves) {
    const body = source.slice(c.spanFrom, c.spanTo)
    const head = imports
      .filter((i) => i.future || (i.from < c.spanFrom && (i.wildcard || i.aliases.some((name) => c.uses.has(name)))))
      .map((i) => i.text)
    head.push(...[...(dependencies.get(c.name) ?? [])].map(importLine))
    files[classPath(c.name)] = (head.length ? `${head.join('\n')}\n\n\n` : '') + body + (body.endsWith('\n') ? '' : '\n')

    // Replace the definition in place. Comments, literals, imports and executable statements outside it keep their bytes.
    const trailingEol = /(?:\r?\n|\r)$/.exec(body)?.[0] ?? ''
    // In a one-line suite Lezer can count the CR but leave the LF outside the definition.
    const eol = trailingEol === '\r' && source[c.spanTo] !== '\n' ? '' : trailingEol
    entryText += source.slice(at, c.spanFrom) + importLine(c.name) + eol
    at = c.spanTo
  }
  files[entry] = entryText + source.slice(at)

  return {
    ok: true,
    files,
    moved: moves.map((c) => ({ name: c.name, from: entry, to: classPath(c.name) })),
    stayed,
    problems: [],
  }
}
