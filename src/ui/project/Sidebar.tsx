import { useMemo, useRef } from 'preact/hooks'
import { t, useLang } from '../../i18n'
import type { Snapshot } from '../../history/history'
import { HistoryPanel } from '../../history/HistoryPanel'
import type { useHistory } from '../../history/useHistory'
import type { ProjectKind } from '../../project/manifest'
import type { FileEntry } from '../../workspace'
import { FileTree } from '../FileTree'
import { Menu, type MenuItem } from '../Menu'
import { SearchPanel } from '../SearchPanel'
import type { Session } from '../session'
import type { ComponentChildren } from 'preact'

export type SidebarTab = 'files' | 'search' | 'classes' | 'objects' | 'api' | 'history'

interface Props {
  tab: SidebarTab
  onTab: (tab: SidebarTab) => void
  kind: ProjectKind
  entries: FileEntry[]
  session: Session | null
  active: string | null
  startFile: string | null
  onSetStartFile?: (path: string) => void
  dirty: ReadonlySet<string>
  historyApi: ReturnType<typeof useHistory>
  searchSignal: number
  onOpenSearch: () => void
  onOpenFile: (path: string) => void
  onNewFile: () => void
  onNewClass: () => void
  onAddFiles: (files: FileList) => Promise<void>
  onRename: (path: string) => void
  onDelete: (path: string) => void
  onOpenSnapshot: (snapshot: Snapshot) => void
  onSaveVersion: () => void
  onChanged: () => void
  /** The class diagram (it needs much of the project's state, so the parent builds it). */
  classes: ComponentChildren
  /** Objects-first projects: the objects in the source and their registered handlers. */
  objects: ComponentChildren
  /** What the engine offers (the reference); built by the parent, which knows the cursor's class. */
  api: ComponentChildren
}

/** The left column: files, class diagram, reference and search; history opens from the status line. */
export function Sidebar(p: Props) {
  const lang = useLang()
  const upload = useRef<HTMLInputElement>(null)
  const addMenu = useMemo<MenuItem[]>(
    () => [
      { label: t('files.newFile'), onSelect: p.onNewFile },
      { label: t('files.newClass'), onSelect: p.onNewClass, disabled: p.kind !== 'project' },
      { label: t('files.upload'), onSelect: () => upload.current?.click(), divider: true },
    ],
    // the handlers are recreated on every render; what matters is what they use
    // bewusst schmal: diese Eingaben ändern das Ergebnis, alles andere ist stabil oder kommt über eine Ref
    [lang, p.kind, p.session, p.entries],
  )
  const { tab } = p
  // the tabs of the sidebar, in the order the arrow keys walk them
  const tabs: Array<{ id: SidebarTab; label: string; title?: string; onSelect?: () => void }> = [
    { id: 'files', label: t('files.title') },
    { id: 'classes', label: t('uml.title') },
    { id: 'objects', label: t('objects.title') },
    { id: 'api', label: t('api.title') },
    { id: 'search', label: t('search.title'), title: 'Ctrl+Shift+F', onSelect: p.onOpenSearch },
  ]
  const choose = (entry: { id: SidebarTab; onSelect?: () => void }) => entry.onSelect?.() ?? p.onTab(entry.id)
  const keys = (event: KeyboardEvent) => {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    const at = Math.max(0, tabs.findIndex((entry) => entry.id === tab))
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (at + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
    const target = tabs[next]
    if (!target) return
    choose(target)
    document.getElementById(`sidebar-tab-${target.id}`)?.focus()
  }
  return (
    <section class={tab === 'classes' || tab === 'objects' ? 'sidebar wide' : 'sidebar'} aria-label={t('a11y.sidebar')}>
      <div class="sidebar-tabs">
        <div class="tab-list" role="tablist" aria-label={t('a11y.sidebar')} onKeyDown={keys}>
          {tabs.map((entry) => (
            <button
              type="button"
              role="tab"
              id={`sidebar-tab-${entry.id}`}
              aria-selected={tab === entry.id}
              aria-controls="sidebar-panel"
              tabIndex={tab === entry.id ? 0 : -1}
              title={entry.title}
              onClick={() => choose(entry)}
            >
              {entry.label}
            </button>
          ))}
        </div>
        {tab === 'files' && <Menu label={`${t('files.add')} ▾`} items={addMenu} align="right" />}
      </div>
      {p.kind === 'legacy' && <p class="badge">{t('project.legacyBadge')}</p>}
      <div
        role="tabpanel"
        id="sidebar-panel"
        class="sidebar-panel"
        aria-labelledby={tab === 'history' ? undefined : `sidebar-tab-${tab}`}
        aria-label={tab === 'history' ? t('history.title') : undefined}
        tabIndex={-1}
      >
      {tab === 'classes' ? (
        p.classes
      ) : tab === 'objects' ? (
        p.objects
      ) : tab === 'files' ? (
        <FileTree entries={p.entries} active={p.active} dirty={p.dirty} startFile={p.startFile} onOpen={p.onOpenFile} onSetStartFile={p.onSetStartFile} onRename={p.onRename} onDelete={p.onDelete} />
      ) : tab === 'api' ? (
        p.api
      ) : tab === 'history' ? (
        <div role="region" aria-label={t('history.title')} class="history-region">
          <h2 class="history-heading">{t('history.title')}</h2>
          <HistoryPanel snapshots={p.historyApi.snapshots} available={p.historyApi.history !== null} onOpen={p.onOpenSnapshot} onSave={p.onSaveVersion} />
        </div>
      ) : (
        p.session && <SearchPanel session={p.session} focusSignal={p.searchSignal} onChanged={p.onChanged} record={p.historyApi.record} />
      )}
      </div>
      <input
        ref={upload}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const input = e.currentTarget
          if (input.files) void p.onAddFiles(input.files).then(() => (input.value = ''))
        }}
      />
    </section>
  )
}
