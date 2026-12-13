import { useEffect, useId, useMemo, useRef, useState } from 'preact/hooks'
import type { FileEntry } from '../workspace'
import { CLASS_DIR } from '../project/classes'
import { t, useLang } from '../i18n'
import { contextMenuButton, openContextMenu, type ContextItem, type ContextMenuPoint } from './ContextMenu'

const plain = (text: string) => text.replace(/\s*…$/, '')

export interface Node {
  name: string
  path: string
  kind: 'file' | 'dir'
  children: Node[]
}

/** Folders first, then files, each alphabetical. */
export function buildTree(entries: readonly FileEntry[]): Node[] {
  const root: Node = { name: '', path: '', kind: 'dir', children: [] }
  const dirs = new Map<string, Node>([['', root]])
  const ensureDir = (path: string): Node => {
    const known = dirs.get(path)
    if (known) return known
    const cut = path.lastIndexOf('/')
    const node: Node = { name: path.slice(cut + 1), path, kind: 'dir', children: [] }
    ensureDir(path.slice(0, Math.max(cut, 0))).children.push(node)
    dirs.set(path, node)
    return node
  }
  for (const entry of entries) {
    if (entry.kind === 'dir') ensureDir(entry.path)
    else {
      const cut = entry.path.lastIndexOf('/')
      ensureDir(cut < 0 ? '' : entry.path.slice(0, cut)).children.push({ name: entry.path.slice(cut + 1), path: entry.path, kind: 'file', children: [] })
    }
  }
  const sort = (node: Node) => {
    node.children.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'dir' ? -1 : 1))
    node.children.forEach(sort)
  }
  sort(root)
  return root.children
}

/** A matching folder keeps all of its children; files can match on any part of their path. */
export function filterTree(nodes: readonly Node[], query: string): Node[] {
  const needle = query.trim().toLowerCase()
  if (!needle) return [...nodes]
  const walk = (list: readonly Node[]): Node[] => list.flatMap((node) => {
    if (node.kind === 'file') return node.path.toLowerCase().includes(needle) ? [node] : []
    const children = walk(node.children)
    return node.path.toLowerCase().includes(needle)
      ? [{ ...node, children: [...node.children] }]
      : children.length ? [{ ...node, children }] : []
  })
  return walk(nodes)
}

interface Props {
  entries: readonly FileEntry[]
  active: string | null
  startFile: string | null
  dirty: ReadonlySet<string>
  collapsed: ReadonlySet<string>
  onToggle: (path: string) => void
  onSetCollapsed: (paths: readonly string[]) => void
  onOpen: (path: string) => void
  onSetStartFile?: (path: string) => void
  onNewFile?: (prefill?: string) => void
  onNewClassHere?: () => void
  onDropFiles?: (files: File[], folder: string) => void
  onRename: (path: string) => void
  onDelete: (path: string) => void
}

export function FileTree({ entries, active, startFile, dirty, collapsed, onToggle, onSetCollapsed, onOpen, onSetStartFile, onNewFile, onNewClassHere, onDropFiles, onRename, onDelete }: Props) {
  useLang()
  const startFileLabel = useId()
  const [query, setQuery] = useState('')
  const [focused, setFocused] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<string | null>(null)
  const list = useRef<HTMLUListElement>(null)
  const tree = useMemo(() => buildTree(entries), [entries])
  const folders = useMemo(() => {
    const out: string[] = []
    const walk = (nodes: readonly Node[]) => nodes.forEach((node) => {
      if (node.kind === 'dir') {
        out.push(node.path)
        walk(node.children)
      }
    })
    walk(tree)
    return out
  }, [tree])
  const shown = useMemo(() => filterTree(tree, query), [tree, query])
  const filtering = query.trim() !== ''
  const visible = useMemo(() => {
    const out: Array<{ node: Node; depth: number }> = []
    const walk = (nodes: readonly Node[], depth: number) => nodes.forEach((node) => {
      out.push({ node, depth })
      if (node.kind === 'dir' && (filtering || !collapsed.has(node.path))) walk(node.children, depth + 1)
    })
    walk(shown, 0)
    return out
  }, [shown, collapsed, filtering])

  // The open file may come from a console link or another sidebar tab; bring its row into view.
  useEffect(() => {
    if (!active) return
    const row = Array.from(list.current?.querySelectorAll<HTMLElement>('[data-path]') ?? []).find((el) => el.dataset.path === active)
    row?.scrollIntoView({ block: 'nearest' })
  }, [active, visible])

  // Roving tabindex: one row in the tree, not two buttons per row, in the page's tab order.
  useEffect(() => {
    if (!focused) return
    const main = Array.from(list.current?.querySelectorAll<HTMLElement>('[data-path]') ?? [])
      .find((el) => el.dataset.path === focused)?.querySelector<HTMLButtonElement>('.row-main')
    main?.focus({ preventScroll: true })
  }, [focused, visible])

  const menuFor = (node: Node): ContextItem[] => [
    { header: node.name },
    ...(node.kind === 'file' && node.path.endsWith('.py') && node.path !== startFile && onSetStartFile
      ? [{ text: t('files.setStartFile'), run: () => onSetStartFile(node.path) }] : []),
    ...(node.kind === 'dir' && onNewFile
      ? [{ text: t('files.newFileHere'), run: () => onNewFile(`${node.path}/`) }] : []),
    // Class files belong in classes/ (imports and the diagram assume it), so offer the action there.
    ...(node.kind === 'dir' && node.path === CLASS_DIR && onNewClassHere
      ? [{ text: t('files.newClassHere'), run: () => onNewClassHere() }] : []),
    { text: plain(t('files.rename')), run: () => onRename(node.path) },
    '-',
    { text: t('files.delete'), danger: true, run: () => onDelete(node.path) },
  ]
  const openMenu = (node: Node, point: ContextMenuPoint) => openContextMenu(point.clientX, point.clientY, menuFor(node), point.trigger)

  const onTreeKey = (event: KeyboardEvent, node: Node, index: number) => {
    if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault()
      event.stopPropagation()
      const box = (event.currentTarget as HTMLElement).getBoundingClientRect()
      openMenu(node, { clientX: box.right, clientY: box.bottom, trigger: event.currentTarget as HTMLButtonElement })
      return
    }
    const opened = filtering || !collapsed.has(node.path)
    let target: Node | undefined
    if (event.key === 'ArrowDown') target = visible[index + 1]?.node
    else if (event.key === 'ArrowUp') target = visible[index - 1]?.node
    else if (event.key === 'Home') target = visible[0]?.node
    else if (event.key === 'End') target = visible[visible.length - 1]?.node
    else if (event.key === 'ArrowRight' && node.kind === 'dir') {
      if (!opened) { event.preventDefault(); onToggle(node.path); return }
      target = visible[index + 1]?.node
    } else if (event.key === 'ArrowLeft') {
      if (node.kind === 'dir' && opened) { event.preventDefault(); onToggle(node.path); return }
      const cut = node.path.lastIndexOf('/')
      if (cut >= 0) target = visible.find((entry) => entry.node.path === node.path.slice(0, cut))?.node
    } else return
    event.preventDefault()
    if (target) setFocused(target.path)
  }

  const rows = visible.map(({ node, depth }, index) => {
    const isOpen = node.kind === 'dir' && (filtering || !collapsed.has(node.path))
    const isStartFile = node.kind === 'file' && node.path === startFile
    return (
      <li key={node.path} class={`row${node.path === active ? ' active' : ''}${dropTarget === node.path ? ' drop-target' : ''}`}
        data-path={node.path} role="treeitem" aria-level={depth + 1}
        aria-expanded={node.kind === 'dir' ? isOpen : undefined}
        aria-selected={node.kind === 'file' ? node.path === active : undefined}
        onContextMenu={(event) => {
          event.preventDefault()
          const main = (event.currentTarget as HTMLElement).querySelector<HTMLButtonElement>('.row-main')
          main?.focus()
          setFocused(node.path)
          openMenu(node, { clientX: event.clientX, clientY: event.clientY, trigger: main ?? undefined })
        }}
        onDragOver={(event) => {
          if (node.kind !== 'dir' || !event.dataTransfer?.types.includes('Files')) return
          event.preventDefault()
          event.stopPropagation()
          setDropTarget(node.path)
        }}
        onDragLeave={() => setDropTarget((prev) => (prev === node.path ? null : prev))}
        onDrop={(event) => {
          if (node.kind !== 'dir' || !event.dataTransfer?.files.length) return
          event.preventDefault()
          event.stopPropagation()
          setDropTarget(null)
          onDropFiles?.(Array.from(event.dataTransfer.files), node.path)
        }}>
        <button type="button" id={`file-row-${index}`} class={node.kind === 'dir' ? 'row-main dir' : 'row-main'}
          style={{ paddingLeft: `${6 + depth * 14}px` }}
          tabIndex={focused === node.path || (focused === null && index === 0) ? 0 : -1}
          onFocus={() => setFocused(node.path)}
          onKeyDown={(event) => onTreeKey(event, node, index)}
          aria-describedby={isStartFile ? startFileLabel : undefined}
          onClick={() => node.kind === 'dir' ? (!filtering && onToggle(node.path)) : onOpen(node.path)}>
          {node.kind === 'dir' && <span class="twisty">{isOpen ? '▾' : '▸'}</span>}
          {node.kind === 'file' && <span class="twisty" />}
          <span class="file-name" title={node.path}>{node.name}</span>
          {node.kind === 'file' && dirty.has(node.path) && <span class="dot" role="img" aria-label={t('tabs.unsaved')}> ●</span>}
        </button>
        {isStartFile && <span class="start-file-badge" id={startFileLabel}>{t('run.entry.label')}</span>}
        <button type="button" class="file-actions" tabIndex={-1} aria-label={t('files.actions', { path: node.path })}
          {...contextMenuButton((point) => openMenu(node, point))}>⋯</button>
      </li>
    )
  })

  const allClosed = folders.length > 0 && folders.every((path) => collapsed.has(path))
  return (
    <div class="tree-wrap">
      <div class="tree-tools">
        <input type="search" class="tree-filter" aria-label={t('files.filter')} placeholder={t('files.filter')}
          value={query} onInput={(event) => { setQuery(event.currentTarget.value); setFocused(null) }} />
        <button type="button" class="tree-collapse" title={allClosed ? t('files.expandAll') : t('files.collapseAll')}
          aria-label={allClosed ? t('files.expandAll') : t('files.collapseAll')}
          onClick={() => onSetCollapsed(allClosed ? [] : folders)}>{allClosed ? '▸' : '▾'}</button>
      </div>
      <ul class="tree" role="tree" aria-label={t('files.title')} ref={list}>{rows}</ul>
      {visible.length === 0 && <p class="tree-empty">{t('files.noMatches')}</p>}
    </div>
  )
}
