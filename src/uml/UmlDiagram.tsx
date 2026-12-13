import { useMemo, useState } from 'preact/hooks'
import { count, t, useLang } from '../i18n'
import { contextMenuButton, type ContextMenuPoint } from '../ui/ContextMenu'
import { attrText, buildGraph, layoutModel, methodText, STEREOTYPE, type Node } from './layout'
import type { ClassKind, ClassModel, Member, ModelClass } from './model'

export interface Marks {
  /** Last clicked in the diagram. */
  selected?: string | null
  /** The editor's cursor is inside this class. */
  cursor?: string | null
  /** The object selected in the world belongs to this class. */
  object?: string | null
  /** This class is armed for placing. */
  armed?: string | null
  /** An event method of this class was called a moment ago (see the trace). */
  fired?: ReadonlySet<string>
}

interface Props {
  model: ClassModel
  /** Compact list instead of the positioned diagram (narrow sidebars). */
  list: boolean
  /** Whether classes can be created here; the empty hint only recommends the button when it works. */
  canCreate: boolean
  /** Diagram mode: show members inside the boxes. */
  details: boolean
  /** Living objects per class name. */
  counts: Record<string, number>
  marks: Marks
  /** Changed since the world was started. */
  stale: ReadonlySet<string>
  /** Image URL per class name (shown in the box header). */
  images?: Record<string, string>
  /** Jump to a user class or one of its members; library classes have no project source, so they are not passed on. */
  onSelect: (info: ModelClass, member?: Member) => void
  onMenu: (point: ContextMenuPoint, info: ModelClass | null, name: string) => void
  /** Set while the world accepts actors: puts a "+" on every actor class that places one. */
  onPlace?: (name: string) => void
}

const RANK: Record<ClassKind, number> = { world: 0, actor: 1, other: 2 }

/**
 * The classes of the project: as a diagram with inheritance arrows, or as a compact list (own classes first,
 * members on demand). Knows neither editor nor world.
 */
export function UmlDiagram({ model, list, canCreate, details, counts, marks, stale, images = {}, onSelect, onMenu, onPlace }: Props) {
  useLang()
  // boxes/list rows with all members shown ("3 weitere anzeigen" was clicked)
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  // list rows whose members are visible at all
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const layout = useMemo(() => (list ? null : layoutModel(model, details)), [model, list, details])
  const rows = useMemo(() => {
    if (!list) return null
    const { nodes } = buildGraph(model, true)
    return [...nodes.values()].sort((a, b) =>
      a.lib !== b.lib ? (a.lib ? 1 : -1) : RANK[a.kind] - RANK[b.kind] || a.name.localeCompare(b.name),
    )
  }, [model, list])

  if (layout ? layout.nodes.length === 0 : rows?.length === 0) {
    return <p class="uml-empty">{t(canCreate ? 'uml.empty' : 'uml.emptyNoCreate')}</p>
  }

  const flip = (set: ReadonlySet<string>, name: string, apply: (next: Set<string>) => void) => {
    const next = new Set(set)
    if (next.has(name)) next.delete(name)
    else next.add(name)
    apply(next)
  }
  const expand = (name: string) => flip(expanded, name, setExpanded)
  const toggleOpen = (name: string) => flip(open, name, setOpen)

  const headContent = (node: Node) => {
    const living = counts[node.name]
    return (
      <>
        {!node.lib && images[node.name] && <img class="uml-img" src={images[node.name]} alt="" />}
        <span class="uml-stereo">{STEREOTYPE[node.kind]}</span>
        <span class="uml-name">
          {node.name}
          {living ? (
            <span class="uml-count" title={t('uml.countHint')}>
              {count('uml.countOne', 'uml.count', living)}
            </span>
          ) : null}
        </span>
      </>
    )
  }

  /** The header: a jump into the source for own classes, plain text for library classes (no project file). */
  const head = (node: Node) => {
    const info = node.lib ? null : (node.info as ModelClass)
    if (!info) return <span class="uml-head is-lib" title={`${node.name} (miniworlds)`}>{headContent(node)}</span>
    return (
      <button
        type="button"
        class="uml-head"
        title={`${node.name} — ${info.file}, ${t('uml.line', { n: info.line })}`}
        data-stale={stale.has(node.name) ? t('uml.stale') : undefined}
        onClick={() => onSelect(info)}
      >
        {headContent(node)}
      </button>
    )
  }

  const placeButton = (node: Node) =>
    onPlace && !node.lib && node.kind === 'actor' ? (
      <button
        type="button"
        class="uml-place"
        aria-label={t('uml.actions.place', { name: node.name })}
        title={t('uml.actions.place', { name: node.name })}
        onClick={(e) => {
          e.stopPropagation()
          onPlace(node.name)
        }}
      >
        +
      </button>
    ) : null

  const menuButton = (node: Node) => {
    const info = node.lib ? null : (node.info as ModelClass)
    return (
      <button type="button" class="uml-actions" aria-label={t('uml.actions', { name: node.name })}
        {...contextMenuButton((point) => onMenu(point, info, node.name))}>⋯</button>
    )
  }

  const boxClasses = (node: Node) =>
    ['uml-box', node.kind, node.lib ? 'lib' : '', marks.selected === node.name ? 'is-selected' : '', marks.cursor === node.name ? 'is-cursor' : '', marks.object === node.name ? 'is-object' : '', marks.armed === node.name ? 'is-armed' : '', marks.fired?.has(node.name) ? 'is-fired' : '', stale.has(node.name) ? 'is-stale' : '']
      .filter(Boolean)
      .join(' ')

  const menuOf = (node: Node) => (e: MouseEvent) => {
    e.preventDefault()
    onMenu(e, node.lib ? null : (node.info as ModelClass), node.name)
  }

  /** Attributes and methods; hidden overflow stays one click away ("n weitere anzeigen"). */
  const memberList = (node: Node, info: ModelClass) => {
    const all = expanded.has(node.name)
    const attrs = all ? info.attributes : node.attrs
    const methods = all ? info.methods : node.methods
    const hiddenAttrs = all ? 0 : node.hiddenAttrs
    const hiddenMethods = all ? 0 : node.hiddenMethods
    return (
      <>
        <ul class="uml-attrs">
          {attrs.map((a) => (
            <li key={a.name}>
              <button type="button" class={a.static ? 'uml-item static' : 'uml-item'} title={`${a.name} — ${t('uml.line', { n: a.line })}`} onClick={() => onSelect(info, a)}>
                {attrText(a)}
              </button>
            </li>
          ))}
          {hiddenAttrs > 0 && (
            <li><button type="button" class="uml-more uml-more-btn" onClick={() => expand(node.name)}>{t('uml.more', { n: hiddenAttrs })}</button></li>
          )}
        </ul>
        <ul class="uml-methods">
          {methods.map((m) => (
            <li key={m.name}>
              <button type="button" class={m.kind === 'event' ? 'uml-item event' : 'uml-item'} title={`${m.name} — ${t('uml.line', { n: m.line })}`} onClick={() => onSelect(info, m)}>
                {methodText(m)}
              </button>
            </li>
          ))}
          {hiddenMethods > 0 && (
            <li><button type="button" class="uml-more uml-more-btn" onClick={() => expand(node.name)}>{t('uml.more', { n: hiddenMethods })}</button></li>
          )}
        </ul>
      </>
    )
  }

  if (list && rows) {
    return (
      <div class="uml-list">
        {rows.map((node) => {
          const info = node.lib ? null : (node.info as ModelClass)
          const hasMembers = !!info && (info.attributes.length > 0 || info.methods.length > 0)
          const isOpen = open.has(node.name)
          return (
            <div key={node.name} class={boxClasses(node)} role="group" aria-label={t('uml.class', { name: node.name })} onContextMenu={menuOf(node)}>
              <div class="uml-header">
                {head(node)}
                {placeButton(node)}
                {hasMembers && (
                  <button type="button" class="uml-toggle" aria-expanded={isOpen} onClick={() => toggleOpen(node.name)}>
                    {isOpen ? t('uml.hideMembers') : t('uml.showMembers')}
                  </button>
                )}
                {menuButton(node)}
              </div>
              {isOpen && info && memberList(node, info)}
            </div>
          )
        })}
      </div>
    )
  }

  return (
    <div class="uml-canvas" style={{ width: `${layout!.width}px`, height: `${layout!.height}px` }}>
      <svg class="uml-edges" width={layout!.width} height={layout!.height} aria-hidden="true">
        {layout!.edges.map((e, i) => (
          <g key={i}>
            <path d={e.path} class={e.secondary ? 'uml-edge secondary' : 'uml-edge'} />
            <path d={e.arrow} class="uml-arrow" />
          </g>
        ))}
      </svg>
      {layout!.nodes.map((node) => {
        const info = node.lib ? null : (node.info as ModelClass)
        return (
          <div
            key={node.name}
            class={boxClasses(node)}
            role="group"
            aria-label={t('uml.class', { name: node.name })}
            style={{ left: `${node.x}px`, top: `${node.y}px`, width: `${node.w}px`, minHeight: `${node.h}px` }}
            onContextMenu={menuOf(node)}
          >
            <div class="uml-header">
              {head(node)}
              {placeButton(node)}
              {menuButton(node)}
            </div>
            {info && details && memberList(node, info)}
          </div>
        )
      })}
    </div>
  )
}
