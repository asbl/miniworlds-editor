import { parser } from '@lezer/python'
import type { SyntaxNode } from '@lezer/common'
import type { ClassModel, ModelClass } from './model'
import { pythonStringValue } from './pythonString'

/**
 * Objects-first projects create their actors and worlds directly (`ship = Actor()`), often inside functions or loops,
 * and attach handlers with decorators (`@ship.register`). This model finds those objects and handlers without running
 * anything, so the editor can list them and insert new handlers at the right place.
 */

export type ObjectKind = 'actor' | 'world' | 'other'

export type RegistrationDecorator = 'register' | 'register_message' | 'register_sensor'

/** How a new handler is attached: plain, to a message, or to a sensor object. */
export interface Registration {
  decorator: RegistrationDecorator
  /** Message text for `register_message`, the sensor object for `register_sensor`. */
  argument?: string
}

export interface ObjectHandler {
  /** Function name (`act`, `on_setup`, …). */
  name: string
  /** 1-based line of the `def`. */
  line: number
  endLine: number
  decorator: RegistrationDecorator
  /** Message text for `register_message`, the sensor object for `register_sensor`. */
  argument?: string
  topLevel: boolean
}

export interface ModelObject {
  /** `name@line` – unique within a file, used by the editor to address the object. */
  id: string
  name: string
  /** Class as written (`miniworlds.Rectangle.from_topleft`). */
  className: string
  /** Simple class name used in the list (`Rectangle`). */
  typeName: string
  kind: ObjectKind
  file: string
  /** 1-based line of the assignment (or of the first handler when there is none). */
  line: number
  endLine: number
  /** Created at module level: a new handler goes before `run()`. */
  topLevel: boolean
  /** Enclosing function or loop, for showing where the object lives. */
  scope: string | null
  /** Offsets of the assignment in this file, for inserting a handler right after it. */
  assignFrom?: number
  assignTo?: number
  assignLine?: number
  handlers: ObjectHandler[]
}

/** Resolves a class name to actor/world; `other` (or null) means "not an object we offer as a target". */
export type ObjectKindOf = (typeName: string, className: string) => ObjectKind | null | undefined

/** Without a class model: worlds are recognised by their name, everything else capitalised counts as an actor. */
export function guessObjectKind(typeName: string): ObjectKind {
  if (!typeName) return 'actor'
  if (/World$/.test(typeName)) return 'world'
  return 'actor'
}

/** Public miniworlds classes that can carry `@obj.register` handlers, when no API index is available yet. */
const ENGINE_ACTORS = new Set([
  'Actor', 'Text', 'TextBox', 'Number', 'Sensor', 'CircleSensor',
  'Point', 'Rectangle', 'Circle', 'Line', 'Ellipse', 'Polygon', 'Triangle', 'Arc',
  'Toolbar', 'Console', 'PagerHorizontal', 'Dialog', 'Overlay',
  'Button', 'Label', 'Input', 'YesNoButton', 'CounterLabel',
  'TileBase', 'Tile', 'Corner', 'Edge',
])

/** Known engine object kind, or null when the name is unknown. */
export function engineObjectKind(typeName: string): ObjectKind | null {
  if (/World$/.test(typeName)) return 'world'
  return ENGINE_ACTORS.has(typeName) ? 'actor' : null
}

const lineStarts = (doc: string): number[] => {
  const starts = [0]
  for (let i = 0; i < doc.length; i++) if (doc[i] === '\n') starts.push(i + 1)
  return starts
}

const lineOf = (starts: readonly number[], offset: number): number => {
  let lo = 0
  let hi = starts.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if ((starts[mid] as number) <= offset) lo = mid
    else hi = mid - 1
  }
  return lo + 1
}

const indentAt = (doc: string, starts: readonly number[], line: number): string => {
  const start = starts[line - 1] ?? 0
  const end = doc.indexOf('\n', start)
  return /^[ \t]*/.exec(doc.slice(start, end === -1 ? doc.length : end))![0]
}

const lineEndAfter = (doc: string, offset: number): number => {
  const nl = doc.indexOf('\n', offset)
  return nl === -1 ? doc.length : nl
}

/** The class part of a call: `miniworlds.Rectangle.from_topleft` → `Rectangle`, `mw.World` → `World`. */
export function simpleClassName(callee: string): string | null {
  const segments = callee.split('.')
  for (let i = segments.length - 1; i >= 0; i--) {
    const segment = segments[i] as string
    if (/^[A-Z_][A-Za-z0-9_]*$/.test(segment)) return segment
  }
  return null
}

const firstArg = (argList: SyntaxNode | null): SyntaxNode | null => {
  let node = argList?.firstChild ?? null
  while (node && ['(', ')', ','].includes(node.name)) node = node.nextSibling
  return node
}

function messageValue(doc: string, node: SyntaxNode): string | undefined {
  if (node.name === 'String') return pythonStringValue(doc.slice(node.from, node.to))
  if (node.name !== 'ContinuedString') return undefined
  let value = ''
  for (let part = node.firstChild; part; part = part.nextSibling) {
    if (part.name === 'Comment') continue
    const text = messageValue(doc, part)
    if (text === undefined) return undefined
    value += text
  }
  return value
}

interface DecoratorInfo {
  target: string
  decorator: RegistrationDecorator
  argument?: string
}

const decoratorInfo = (doc: string, decorator: SyntaxNode): DecoratorInfo | null => {
  let expression = decorator.firstChild?.nextSibling ?? null // skip the "@"
  if (!expression) return null
  let argList: SyntaxNode | null = null
  if (expression.name === 'CallExpression') {
    argList = expression.getChild('ArgList')
    expression = expression.firstChild
  }
  if (!expression) return null
  // Lezer keeps `@a.register` as flat children (VariableName, ".", VariableName) rather than a MemberExpression.
  const parts: SyntaxNode[] = []
  for (let node: SyntaxNode | null = expression; node; node = node.nextSibling) {
    if (node.name === 'ArgList') argList = node
    else parts.push(node)
  }
  let methodNode: SyntaxNode | null = null
  let target = ''
  if (parts.length === 1 && parts[0]!.name === 'MemberExpression') {
    const member = parts[0]!
    methodNode = member.lastChild
    if (member.firstChild) target = doc.slice(member.firstChild.from, member.firstChild.to)
  } else {
    if (parts.length < 3) return null
    methodNode = parts[parts.length - 1]!
    target = doc.slice(parts[0]!.from, parts[parts.length - 2]!.from)
  }
  if (!methodNode) return null
  const method = doc.slice(methodNode.from, methodNode.to)
  if (method !== 'register' && method !== 'register_message' && method !== 'register_sensor') return null
  const argumentNode = firstArg(argList)
  const argument = argumentNode ? doc.slice(argumentNode.from, argumentNode.to) : undefined
  return {
    target,
    decorator: method,
    argument: method === 'register_message' && argumentNode ? messageValue(doc, argumentNode) : argument,
  }
}

const isDefinition = (node: SyntaxNode): boolean =>
  ['FunctionDefinition', 'ClassDefinition', 'DecoratedStatement'].includes(node.name)

/** Names a statement can write or delete, excluding the bodies of definitions. */
function visitBindings(node: SyntaxNode, add: (target: SyntaxNode | null) => void): void {
  if (isDefinition(node)) {
    const def = node.name === 'DecoratedStatement' ? node.getChild('FunctionDefinition') ?? node.getChild('ClassDefinition') : node
    add(def?.getChild('VariableName') ?? null)
    return
  }
  switch (node.name) {
    case 'AssignStatement':
    case 'UpdateStatement':
    case 'ForStatement':
    case 'DeleteStatement': {
      const end = node.name === 'ForStatement' ? node.getChild('in')?.from
        : node.name === 'DeleteStatement' ? node.to : node.lastChild?.from
      const target = (part: SyntaxNode): void => {
        if (part.name === 'VariableName') add(part)
        if (['ArrayExpression', 'TupleExpression', 'ParenthesizedExpression', 'StarredExpression'].includes(part.name)) {
          for (let child = part.firstChild; child; child = child.nextSibling) target(child)
        }
      }
      for (let part = node.firstChild; part && part.from < (end ?? node.from); part = part.nextSibling) target(part)
      break
    }
    case 'WithStatement':
    case 'TryStatement':
      for (let part = node.firstChild; part; part = part.nextSibling) {
        if (part.name === 'as') add(part.nextSibling)
      }
      break
    case 'ImportStatement':
    case 'ScopeStatement':
      for (let part = node.firstChild; part; part = part.nextSibling) add(part)
      break
    case 'NamedExpression':
      add(node.firstChild)
  }
}

/** Bindings that can hide an enclosing object throughout a function body. */
function functionBindings(doc: string, fn: SyntaxNode): Set<string> {
  const names = new Set<string>()
  const add = (node: SyntaxNode | null) => {
    if (node?.name === 'VariableName') names.add(doc.slice(node.from, node.to))
  }
  const params = fn.getChild('ParamList')
  let readParameter = true
  for (let part = params?.firstChild; part; part = part.nextSibling) {
    if (part.name === ',') readParameter = true
    if (readParameter && part.name === 'VariableName') {
      add(part)
      readParameter = false
    }
  }

  const visit = (node: SyntaxNode) => {
    visitBindings(node, add)
    if (isDefinition(node)) return
    for (let child = node.firstChild; child; child = child.nextSibling) visit(child)
  }
  const body = fn.getChild('Body')
  if (body) visit(body)
  return names
}

interface Walk {
  /** Distinguishes equal names in different functions and loops. */
  scopeKey: string
  scope: string | null
  nested: boolean
  inClassBody: boolean
  parent?: Walk
  locals?: Set<string>
}

/** All objects of one source file, in source order. */
export function parseObjects(source: string, file = '', kindOf?: ObjectKindOf): ModelObject[] {
  const starts = lineStarts(source)
  const objects = new Map<string, ModelObject>()
  const bindings = new Set<string>()
  const listTypes = new Map<string, string>()

  function lookup<T>(map: Map<string, T>, name: string, ctx: Walk): T | undefined {
    for (let scope: Walk | undefined = ctx; scope; scope = scope.parent) {
      const key = `${scope.scopeKey}:${name}`
      if (map.has(key)) return map.get(key)
      if (bindings.has(key) || scope.locals?.has(name)) return undefined
    }
    return undefined
  }

  const create = (key: string, name: string, className: string, typeName: string, node: SyntaxNode, ctx: Walk, topLevel: boolean): ModelObject => {
    const line = lineOf(starts, node.from)
    const object: ModelObject = {
      id: `${name}@${line}`,
      name,
      className,
      typeName,
      kind: kindOf?.(typeName, className) ?? guessObjectKind(typeName),
      file,
      line,
      endLine: lineOf(starts, Math.max(node.from, node.to - 1)),
      topLevel,
      scope: ctx.scope,
      handlers: [],
    }
    objects.set(key, object)
    return object
  }

  const assignment = (node: SyntaxNode, ctx: Walk) => {
    const target = node.firstChild
    if (target?.name !== 'VariableName') return
    const name = source.slice(target.from, target.to)
    const key = `${ctx.scopeKey}:${name}`
    bindings.add(key)
    listTypes.delete(key)
    const value = node.lastChild
    if (value?.name !== 'CallExpression') {
      objects.delete(key) // overwritten with something that is not an object
      return
    }
    const callee = value.firstChild
    if (!callee) return
    const className = source.slice(callee.from, callee.to)
    const typeName = simpleClassName(className)
    const earlier = objects.get(key)
    const placeholder = earlier && earlier.assignTo === undefined ? earlier.handlers : []
    objects.delete(key)
    if (!typeName) return
    const object = create(key, name, className, typeName, node, ctx, !ctx.nested)
    object.handlers = placeholder // a decorator above the assignment already collected handlers
    object.assignFrom = node.from
    object.assignTo = node.to
    object.assignLine = lineOf(starts, node.from)
  }

  /** `pipes.append(Actor(...))`: remember what the list holds, so `for pipe in pipes` knows its type. */
  const expression = (node: SyntaxNode, ctx: Walk) => {
    const call = node.firstChild
    if (call?.name !== 'CallExpression') return
    const callee = call.firstChild
    if (callee?.name !== 'MemberExpression') return
    const listNode = callee.firstChild
    const methodNode = callee.lastChild
    if (!listNode || listNode.name !== 'VariableName' || !methodNode) return
    if (source.slice(methodNode.from, methodNode.to) !== 'append') return
    const argument = firstArg(call.getChild('ArgList'))
    if (argument?.name !== 'CallExpression') return
    const inner = argument.firstChild
    const typeName = inner ? simpleClassName(source.slice(inner.from, inner.to)) : null
    if (typeName) listTypes.set(`${ctx.scopeKey}:${source.slice(listNode.from, listNode.to)}`, typeName)
  }

  const decorator = (node: SyntaxNode, ctx: Walk) => {
    const info = decoratorInfo(source, node)
    if (!info) return
    const definition = node.parent?.getChild('FunctionDefinition')
    const nameNode = definition?.getChild('VariableName')
    if (!definition || !nameNode) return
    const key = `${ctx.scopeKey}:${info.target}`
    const object = lookup(objects, info.target, ctx) ?? create(key, info.target, '', '', node, ctx, !ctx.nested)
    object.handlers.push({
      name: source.slice(nameNode.from, nameNode.to),
      line: lineOf(starts, definition.from),
      endLine: lineOf(starts, Math.max(definition.from, definition.to - 1)),
      decorator: info.decorator,
      argument: info.argument,
      topLevel: !ctx.nested,
    })
  }

  const definition = (node: SyntaxNode, ctx: Walk) => {
    const nameNode = node.getChild('VariableName')
    const body = node.getChild('Body')
    if (!body) return
    walk(body, {
      scopeKey: `fn:${node.from}`,
      scope: nameNode ? source.slice(nameNode.from, nameNode.to) : ctx.scope,
      nested: true,
      inClassBody: false,
      parent: ctx.inClassBody ? ctx.parent : ctx,
      locals: functionBindings(source, node),
    })
  }

  const decorated = (node: SyntaxNode, ctx: Walk) => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.name === 'Decorator') decorator(child, ctx)
    }
    const fn = node.getChild('FunctionDefinition')
    if (fn) definition(fn, ctx)
  }

  const loop = (node: SyntaxNode, ctx: Walk) => {
    let target: SyntaxNode | null = null
    let iterable: SyntaxNode | null = null
    let afterIn = false
    for (let child = node.firstChild; child && child.name !== 'Body'; child = child.nextSibling) {
      if (child.name === 'in') afterIn = true
      else if (!afterIn && !target && child.name !== 'for') target = child
      else if (afterIn && !iterable) iterable = child
    }
    const inner: Walk = {
      scopeKey: `loop:${node.from}`,
      scope: ctx.scope ?? (target?.name === 'VariableName' ? `for ${source.slice(target.from, target.to)}` : 'loop'),
      nested: true,
      inClassBody: false,
      parent: ctx,
    }
    if (target?.name === 'VariableName' && iterable?.name === 'VariableName') {
      const name = source.slice(target.from, target.to)
      const typeName = lookup(listTypes, source.slice(iterable.from, iterable.to), ctx)
      bindings.add(`${inner.scopeKey}:${name}`)
      if (typeName) create(`${inner.scopeKey}:${name}`, name, typeName, typeName, target, inner, false)
    }
    const body = node.getChild('Body')
    if (body) walk(body, inner)
  }

  function walk(node: SyntaxNode, ctx: Walk) {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      switch (child.name) {
        case 'ClassDefinition': {
          const body = child.getChild('Body')
          if (body) walk(body, { ...ctx, scopeKey: `class:${child.from}`, inClassBody: true, parent: ctx, locals: undefined })
          break
        }
        case 'FunctionDefinition':
          definition(child, ctx)
          break
        case 'DecoratedStatement':
          decorated(child, ctx)
          break
        case 'ForStatement':
          loop(child, ctx)
          break
        case 'WhileStatement': {
          const body = child.getChild('Body')
          if (body) walk(body, { ...ctx, scopeKey: `loop:${child.from}`, scope: ctx.scope ?? 'while', nested: true, parent: ctx, locals: undefined })
          break
        }
        case 'Body':
          walk(child, { ...ctx, scopeKey: `body:${child.from}`, nested: true, parent: ctx, locals: undefined })
          break
        case 'AssignStatement':
          if (!ctx.inClassBody) assignment(child, ctx)
          break
        case 'ExpressionStatement':
          if (!ctx.inClassBody) expression(child, ctx)
          break
        default:
          walk(child, ctx)
      }
    }
  }

  walk(parser.parse(source).topNode, { scopeKey: '', scope: null, nested: false, inClassBody: false })
  return [...objects.values()].sort((a, b) => a.line - b.line || a.name.localeCompare(b.name))
}

/** Objects of all Python files, for the object list. */
export function collectObjects(files: Record<string, string>, kindOf?: ObjectKindOf): ModelObject[] {
  return Object.entries(files)
    .flatMap(([file, source]) => parseObjects(source, file, kindOf))
    .sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line)
}

export interface WorldStart {
  /** The call and the module statement that contains it (they may be the same). */
  from: number
  moduleFrom: number
  suiteFrom: number
  uncertain?: true
}

/** Find the first world start along module statements and directly called module functions. */
export function worldStart(doc: string, objects: ModelObject[], kindOf?: ObjectKindOf): WorldStart | undefined {
  const knownWorldTypes = new Set(objects.filter((object) => object.kind === 'world').map((object) => object.className))
  const functions = new Map<string, SyntaxNode>()
  const active = new Set<SyntaxNode>()
  let firstRun: WorldStart | undefined
  function findWorldRun(node: SyntaxNode, moduleFrom: number, entryFrom = node.from): WorldStart | undefined {
    if (isDefinition(node)) {
      if (node.name === 'FunctionDefinition' && node.parent?.name === 'Script') {
        const name = node.getChild('VariableName')
        const body = node.getChild('Body')
        if (name && body) functions.set(doc.slice(name.from, name.to), body)
      }
      return undefined
    }
    if (node.name === 'ExpressionStatement') {
      const source = doc.slice(node.from, node.to)
      const run = /^([\p{L}_][\p{L}\p{N}_]*)\s*\.\s*run\s*\(/u.exec(source)
      if (run) {
        const start = { from: node.from, moduleFrom, suiteFrom: statementSuite(node)?.from ?? 0 }
        firstRun ??= start
        const knownBefore = (end: number, moduleOnly: boolean) => parseObjects(doc.slice(0, end), '', kindOf).some((o) =>
          o.name === run[1] && (!moduleOnly || o.topLevel) && (o.kind === 'world' || knownWorldTypes.has(o.className)))
        return knownBefore(node.from, false) || knownBefore(entryFrom, true) ? start : undefined
      }
      const call = /^([\p{L}_][\p{L}\p{N}_]*)\s*\(\s*\)$/u.exec(source)
      const body = call && functions.get(call[1]!)
      if (!body || active.has(body)) return undefined
      active.add(body)
      const start = findWorldRun(body, moduleFrom, entryFrom)
      active.delete(body)
      return start
    }
    for (let child = node.firstChild; child; child = child.nextSibling) {
      const start = findWorldRun(child, moduleFrom, active.size > 0 ? entryFrom : child.from)
      if (start) return start
    }
    return undefined
  }
  for (let node = parser.parse(doc).topNode.firstChild; node; node = node.nextSibling) {
    const start = findWorldRun(node, node.from)
    if (start) return start
  }
  if (firstRun) return firstRun
  // An alias or callback can start a world inside a function. EOF is not safe in that case.
  for (const body of functions.values()) {
    const possible = findWorldRun(body, 0, doc.length)
    if (possible) return { ...possible, uncertain: true }
  }
  return undefined
}

const isSuite = (node: SyntaxNode): boolean => node.name === 'Body' || node.name === 'Script'

function statementSuite(node: SyntaxNode): SyntaxNode | null {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (isSuite(parent)) return parent
  }
  return null
}

/** The object whose assignment or handler contains this line. */
export function objectAtLine(objects: readonly ModelObject[], file: string, line: number): ModelObject | null {
  let hit: ModelObject | null = null
  for (const object of objects) {
    if (object.file !== file) continue
    const end = Math.max(object.endLine, ...object.handlers.map((h) => h.endLine))
    if (line >= object.line && line <= end) hit = object
  }
  return hit
}

export function classObjectLinks(model: ClassModel | null, objects: ModelObject[]) {
  const classFor = new Map<ModelObject, ModelClass>()
  const objectsFor = new Map<ModelClass, ModelObject[]>()
  const classes = new Map<string, ModelClass | null>()
  for (const info of model?.classes ?? []) classes.set(info.name, classes.has(info.name) ? null : info)
  for (const library of model?.libraries ?? []) classes.delete(library.name)
  for (const object of objects) {
    const info = classes.get(object.className)
    if (!info || object.assignTo === undefined || object.kind !== info.kind) continue
    classFor.set(object, info)
    const list = objectsFor.get(info) ?? []
    list.push(object)
    objectsFor.set(info, list)
  }
  return { classFor, objectsFor }
}

export interface ObjectTarget {
  id: string
  name: string
  className: string
  typeName: string
  kind: ObjectKind
  scope: string | null
  line: number
}

/** Objects a method block can be attached to: real actors and worlds, not every capitalised call. */
export function objectTargets(doc: string, kindOf?: ObjectKindOf): ObjectTarget[] {
  const objects = parseObjects(doc, '', kindOf)
  const start = worldStart(doc, objects, kindOf)
  return objects
    .filter((object) => object.kind === 'actor' || object.kind === 'world')
    .filter((object) => registrationAnchor(doc, object, start) !== null)
    .map((object) => ({
      id: object.id,
      name: object.name,
      className: object.className,
      typeName: object.typeName || object.className || '?',
      kind: object.kind,
      scope: object.scope,
      line: object.line,
    }))
}

export interface LocalHandlerSite {
  from: number
  to: number
  insert: string
}

interface RegistrationAnchor extends LocalHandlerSite {
  suffix: string
}

export function moduleRegistrationAnchor(doc: string, start: WorldStart | undefined): RegistrationAnchor {
  const from = start?.moduleFrom ?? doc.length
  const insert = from > 0 ? (doc[from - 1] === '\n' ? '\n' : '\n\n') : ''
  return { from, to: from, insert, suffix: '\n\n' }
}

export function registrationAnchor(doc: string, object: ModelObject, start: WorldStart | undefined): RegistrationAnchor | null {
  if (start?.uncertain) return null
  const tree = parser.parse(doc)
  const assignment = object.assignFrom
  const suite = assignment === undefined ? null : statementSuite(tree.resolveInner(assignment, 1))
  const valid = (site: RegistrationAnchor) =>
    suite && bindingWrites(doc, suite, site.from).get(object.name) === assignment ? site : null
  if (object.topLevel) {
    const site = moduleRegistrationAnchor(doc, start)
    return valid(site)
  }

  if (start && assignment !== undefined) {
    if (suite?.from === start.suiteFrom) {
      if (assignment >= start.from) return null
      const lineStart = doc.lastIndexOf('\n', start.from - 1) + 1
      const indent = doc.slice(lineStart, start.from)
      if (!indent.trim()) return valid({ from: start.from, to: start.from, insert: '\n' + indent, suffix: '\n\n' })
    } else if (assignment >= start.moduleFrom) {
      return null
    }
  }

  const site = localHandlerSite(doc, object)
  if (!site) return null
  const anchor = { ...site, suffix: '' }
  return assignment === undefined ? anchor : valid(anchor)
}

/**
 * Where a handler for a locally created object goes: right after its assignment (inside the function or loop), or
 * after its last handler when the object comes from a list (`for pipe in pipes`).
 */
export function localHandlerSite(doc: string, object: ModelObject): LocalHandlerSite | null {
  const starts = lineStarts(doc)
  if (object.assignTo !== undefined && object.assignLine !== undefined) {
    const start = starts[object.assignLine - 1] ?? 0
    if (doc.slice(start, object.assignFrom).trim()) return null // A compound statement on a single line.
    const end = lineEndAfter(doc, object.assignTo)
    return { from: end, to: end, insert: '\n\n' + indentAt(doc, starts, object.assignLine) }
  }
  const last = object.handlers[object.handlers.length - 1]
  if (!last) return null
  const end = lineEndAfter(doc, starts[last.endLine - 1] ?? 0)
  return { from: end, to: end, insert: '\n\n' + indentAt(doc, starts, last.line) }
}

/** Last possible writes before a point in one suite. We cannot assume a branch is skipped. */
function bindingWrites(doc: string, suite: SyntaxNode, before: number): Map<string, number> {
  const writes = new Map<string, number>()
  const visit = (node: SyntaxNode): void => {
    if (node.from >= before) return
    visitBindings(node, (target) => {
      if (target?.name === 'VariableName' && target.from < before) writes.set(doc.slice(target.from, target.to), node.from)
    })
    if (isDefinition(node)) return
    for (let child = node.firstChild; child; child = child.nextSibling) visit(child)
  }
  visit(suite)
  return writes
}

/** Targets with a statically visible assignment before the decorator can be evaluated. */
export function visibleSensorTargets(doc: string, objects: ModelObject[], receiver: ModelObject, at: number): string[] {
  const tree = parser.parse(doc)
  const suites = (offset: number, before = offset) => {
    const result = []
    for (let node = tree.resolveInner(offset, 1); node.parent; node = node.parent) {
      if (isSuite(node.parent)) {
        result.push({ suite: node.parent, before })
        before = node.parent.parent?.from ?? node.from
      }
    }
    return result
  }
  const reference = receiver.assignFrom ?? lineStarts(doc)[(receiver.handlers.at(-1)?.line ?? 1) - 1] ?? 0
  const visible = receiver.topLevel ? [{ suite: tree.topNode, before: at }] : suites(reference, at)
  const candidates = objects.flatMap((object) => {
    if (object.name === receiver.name || object.assignFrom === undefined) return []
    const suite = suites(object.assignFrom)[0]?.suite.from
    return suite !== undefined ? [{ object, suite }] : []
  })

  const names = new Set<string>()
  const targets: string[] = []
  for (const { suite, before } of visible) {
    const writes = bindingWrites(doc, suite, before)
    for (const { object, suite: candidateSuite } of candidates) {
      if (suite.from !== candidateSuite || names.has(object.name)) continue
      names.add(object.name)
      if (object.kind === 'actor' && (object.assignTo ?? Infinity) <= before && writes.get(object.name) === object.assignFrom) {
        targets.push(object.name)
      }
    }
    for (const name of writes.keys()) names.add(name)
    const fn = suite.parent
    if (fn?.name === 'FunctionDefinition') {
      for (const name of functionBindings(doc, fn)) names.add(name)
    }
  }
  return targets
}
