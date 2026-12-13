import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { Workspace, FileEntry } from '../workspace'
import type { Collab } from '../collab/collab'
import { useCollabInfo } from '../collab/useCollabInfo'
import { useRemoteConsoles, useShareRun } from '../collab/useShareRun'
import { t, useLang } from '../i18n'
import { useLanguage } from '../language/useLanguage'
import type { LanguageService } from '../language/service'
import { useClassModel } from '../uml/useModel'
import { classObjectLinks, collectObjects, engineObjectKind, objectAtLine, parseObjects, type ModelObject, type ObjectKindOf } from '../uml/objects'
import { sensorTargets } from '../blocks/insert'
import { detectKind, MANIFEST_FILE } from '../project/manifest'
import type { Catalog } from '../packages/catalog'
import { useNarrow } from './useNarrow'
import { loadPreferences } from './preferences'
import { HistoryDialog } from '../history/HistoryDialog'
import type { Snapshot } from '../history/history'
import { useHistory } from '../history/useHistory'
import { engineTier } from '../packages/versions'
import type { Runner } from '../runtime/runner'
import { runtimeConfig, useProgram, type ProgramApi, type RunOutcome } from './useProgram'
import { useSettings } from './useSettings'
import { useCatalog } from './hooks'
import { PackagesDialog } from './PackagesDialog'
import { WorldPanel } from './WorldPanel'
import { useMiniworlds, useMiniworldsMeta } from '../miniworlds/useMiniworlds'
import { ActorCard } from '../miniworlds/ActorCard'
import { WorldStrip } from '../miniworlds/WorldStrip'
import { useTaskChecks } from '../tasks/useTaskChecks'
import { useAutoReload } from './useAutoReload'
import { useAutoReloadSetting, useMode, type ViewMode } from './useMode'
import { ClassPanel, useClassPanelView } from './project/ClassPanel'
import { EditorPane } from './project/EditorPane'
import { ProjectToolbar } from './project/ProjectToolbar'
import { Sidebar, type SidebarTab } from './project/Sidebar'
import { availableSidebarTabs } from './project/sidebarTabs'
import { Splitter } from './project/Splitter'
import type { Pane } from './project/layout'
import { useEditorSession } from './project/useEditorSession'
import { ObjectPanel } from './project/ObjectPanel'
import { useFileOps } from './project/useFileOps'
import { useHistoryActions } from './project/useHistoryActions'
import { useRenameClass } from './project/useRenameClass'
import { useReport } from './project/useReport'
import { usePanelWidths } from './project/usePanelWidths'
import { useCollapsedFolders } from './project/useCollapsedFolders'
import { useSessionState } from './project/useSessionState'
import { useStaleClasses } from './project/useStaleClasses'
import { useTrace } from '../trace/useTrace'
import { suggestIdeas } from '../tasks/suggest'
import { LiveSync } from '../live/liveSync'
import { ApiPanel } from '../api/ApiPanel'
import { BlocksPanel } from '../blocks/BlocksPanel'
import { engineBaseOf, snippetFor, usedClassesOf, type ApiMember } from '../api/apiIndex'
import { useAnchorIndex, useApiIndex } from '../api/useApi'
import { classAtLine, type ModelClass } from '../uml/model'
import { matchesHandler } from '../events/events'
import { askEvent } from '../events/reactDialog'
import { confirmDialog, infoDialog } from './dialogs'
import { reportError } from './project/reportError'
import { automaticStartFile } from './pickEntry'

interface Props {
  serverStatus?: string
  pythonSettingsOpen?: boolean
  onClosePythonSettings?: () => void
  workspace: Workspace
  projectName: string
  runner: Runner
  catalog: Catalog
  language: LanguageService
  /** The parent calls this to flush unsaved edits before export, switching projects, etc. */
  registerFlush: (flush: (() => Promise<void>) | null, pending?: () => Record<string, string>) => void
  /** The page the editor is embedded in runs and stops the program through this (see `src/embed/`). */
  registerProgram?: (api: ProgramApi | null) => void
  /** Backup with pending editor texts on top of the stored files (used when saving failed). */
  onBackup?: (pending: Record<string, string>) => Promise<void>
  /** The project belongs to a page that embeds the editor: no "saved in the browser" notes. */
  embedded?: boolean
  /** The project is shared with others: their changes arrive through this. */
  collab?: Collab | null
}

/**
 * One open project: wires the project's state (files, session, program, world, class model, history) together and
 * lays out the toolbar, the three columns (sidebar, editor, world) and the dialogs. The parts live in `./project/`.
 */
/** Working together: a safe state every minute, so that what somebody deletes by mistake is not older than that. */
const COLLAB_HISTORY_MS = 60 * 1000

export function ProjectView({ workspace, projectName, runner, catalog, language, registerFlush, registerProgram, onBackup, pythonSettingsOpen, onClosePythonSettings, embedded = false, collab = null, serverStatus }: Props) {
  const lang = useLang()
  const { fs } = workspace
  const [entries, setEntries] = useState<FileEntry[]>([])
  // closed folders survive a sidebar tab switch and a reload; they belong to the project, not to FileTree
  const { collapsed, toggle: toggleCollapsed, setAll: setCollapsed } = useCollapsedFolders(projectName)
  const [requestedTab, setTab] = useState<SidebarTab>(() => loadPreferences().sidebar)
  const [cursor, setCursor] = useState<{ path: string; line: number } | null>(null)
  const [searchSignal, setSearchSignal] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [showPackages, setShowPackages] = useState(false)
  const [problems, setProblems] = useState(0)
  // narrow screens (tablets, phones): one pane at a time instead of three columns
  const narrow = useNarrow()
  const [pane, setPane] = useState<Pane>('editor')
  const panels = usePanelWidths()
  const metaFlush = useRef<() => Promise<void>>(async () => {})

  const refresh = useCallback(async () => setEntries(await fs.list()), [fs])
  const { mount, host, session } = useEditorSession({ fs, projectName, collab, lang, registerFlush, flushMeta: metaFlush, refresh, onCursor: (position) => {
      setCursor(position)
      collab?.setFocus(position.path, position.line)
    }, onProblems: setProblems })
  const state = useSessionState(session)
  const collabInfo = useCollabInfo(collab)
  useShareRun(collab, runner)
  const remoteConsoles = useRemoteConsoles(collab)
  // somebody who watches, or whose turn it is not, cannot type
  useEffect(() => {
    host.current?.setLocked(workspace.readOnly || (collabInfo?.locked ?? false))
  }, [workspace.readOnly, collabInfo?.locked, session, host])
  // "follow": open the file and line another person is at, whenever that changes
  const followed = collabInfo?.following != null ? collabInfo.people.find((p) => p.id === collabInfo.following) : undefined
  const followKey = followed?.focus ? `${followed.focus.path}:${followed.focus.line}` : ''
  useEffect(() => {
    if (!followed?.focus || !session) return
    setPane('editor')
    void session.open(followed.focus.path, { line: followed.focus.line, column: 0, length: 0 })
  }, [followKey, session])
  // what the others changed: the file list, tabs of files that are gone, text that was replaced under an open editor
  useEffect(() => {
    if (!collab || !session) return
    collab.onRemote = (change) => {
      void refresh()
      for (const path of change.removed) void session.removed(path)
      for (const path of change.replaced) void session.reload(path)
      if (change.written.length > 0) session.externalChange()
    }
    return () => {
      collab.onRemote = () => {}
    }
  }, [collab, session, refresh])
  const kind = detectKind(entries)

  const historyApi = useHistory(workspace, fs, session, collab ? COLLAB_HISTORY_MS : undefined)
  const { settings, loaded: settingsLoaded, load: loadSettingsNow, update: updateSettings } = useSettings(
    fs, kind, projectName, session, entries, state.dirty.has(MANIFEST_FILE), workspace.readOnly,
  )
  const startFile = settingsLoaded ? automaticStartFile(entries.filter((entry) => entry.kind === 'file').map((entry) => entry.path), settings.entry) : null
  const canSetStartFile = settingsLoaded && !workspace.readOnly && !collab?.readOnly && !collabInfo?.locked
  const { data: versions, status: catalogStatus } = useCatalog(catalog)
  const [mode, setMode] = useMode(projectName)
  const [autoReload, setAutoReload] = useAutoReloadSetting()
  // The Miniworlds view needs the ScenarioHost, which exists from miniworlds 4.4.0.15 on.
  const effectiveVersion = settings.miniworlds ?? versions?.latest ?? null
  const miniworldsSupported = effectiveVersion === null || engineTier(effectiveVersion) === 'full'
  const view = mode === 'miniworlds' && miniworldsSupported ? 'miniworlds' : 'program'
  const restoreWorkedRef = useRef<(snapshot: Snapshot) => void>(() => {})
  const program = useProgram({
    runner,
    catalog,
    fs,
    session,
    host,
    settings,
    settingsLoaded,
    freshSettings: loadSettingsNow,
    mode: view,
    refresh,
    setEntry: (entry) => updateSettings({ entry }),
    onWorked: (texts) => void historyApi.markWorked(texts),
    restorePoint: async () => {
      const snapshot = await historyApi.workedBefore()
      return snapshot ? () => restoreWorkedRef.current(snapshot) : null
    },
  })
  const metaApi = useMiniworldsMeta(fs, refresh, workspace.readOnly)
  metaFlush.current = metaApi.flush
  const gf = useMiniworlds(runner, metaApi)
  const sessionRef = useRef<typeof session>(null)
  sessionRef.current = session
  const live = useMemo(() => new LiveSync(runner, fs, () => sessionRef.current), [runner, fs])
  useEffect(() => {
    if (host.current) host.current.onNumberChange = () => live.request()
    return () => live.dispose()
  }, [live, host, session])
  const reloader = useAutoReload({ enabled: view === 'miniworlds' && autoReload, session, runner, fs, live, reload: () => void program.run() })
  const installedVersion = program.state.version
  const waitingForInput = program.state.input !== null
  useEffect(() => {
    if (waitingForInput) setPane('world') // the program asks for a line: the console is where to type it
  }, [waitingForInput])
  const modelSupported = installedVersion ? engineTier(installedVersion) === 'full' : miniworldsSupported
  const classModel = useClassModel({ runner, session, fs, supported: modelSupported, ready: installedVersion !== null && program.state.phase !== 'booting', fileSignal: entries })
  const stale = useStaleClasses(classModel, gf.state.active)
  const apiIndex = useApiIndex(runner, installedVersion, modelSupported)
  const anchors = useAnchorIndex()
  const cursorClass = classModel.model && cursor ? classAtLine(classModel.model, cursor.path, cursor.line) : null
  const apiStart = apiIndex ? engineBaseOf(classModel.model, apiIndex, cursorClass) : null
  const objectKindOf = useMemo<ObjectKindOf | undefined>(() => {
    if (!classModel.model && !apiIndex) return undefined
    return (typeName: string) => {
      const user = classModel.model?.classes.find((c) => c.name === typeName)
      if (user) return user.kind
      const lib = classModel.model?.libraries.find((l) => l.name === typeName)
      if (lib) return lib.kind
      const api = apiIndex?.classes[typeName]
      if (api) return api.kind
      return engineObjectKind(typeName) ?? 'other'
    }
  }, [classModel.model, apiIndex])
  const allObjects = useMemo(() => collectObjects(classModel.files, objectKindOf), [classModel.files, objectKindOf])
  const objects = useMemo(() => allObjects.filter((o) => (o.kind === 'actor' || o.kind === 'world') && (o.topLevel || o.assignTo !== undefined || o.handlers.length > 0)), [allObjects])
  const pythonOpen = state.active?.endsWith('.py') ?? false
  const hasClasses = !!classModel.model?.classes.length
  const available = useMemo(() => availableSidebarTabs({ kind, hasClasses, objects: objects.length, pythonOpen }), [kind, hasClasses, objects.length, pythonOpen])
  const tab = available.includes(requestedTab) ? requestedTab : 'files'
  const firstFilePending = useRef(true)
  useEffect(() => {
    if (state.active !== null) firstFilePending.current = false
    if (requestedTab === 'blocks' && firstFilePending.current) return
    if (tab !== requestedTab) setTab(tab)
  }, [state.active, requestedTab, tab])
  // the reference lists only what this program builds on and creates, not every class the engine ships
  const apiUsed = useMemo(() => (apiIndex ? usedClassesOf(apiIndex, classModel.model, allObjects) : []), [apiIndex, classModel.model, allObjects])
  const cursorObject = cursor ? objectAtLine(objects, cursor.path, cursor.line) : null
  const links = useMemo(() => classObjectLinks(classModel.model, objects), [classModel.model, objects])
  const [objectFilter, setObjectFilter] = useState<string | null>(null)
  const linkedTarget = useRef(false)
  useLayoutEffect(() => {
    if (!linkedTarget.current) return
    linkedTarget.current = false
    const selector = tab === 'classes' ? '.uml-box.is-selected .uml-head' : '.object-open'
    document.querySelector<HTMLButtonElement>(selector)?.focus()
  }, [tab])
  const editable = !!session && !workspace.readOnly && !collabInfo?.locked
  useEffect(() => {
    if (host.current) host.current.objectKind = objectKindOf
  }, [objectKindOf, host, session])
  // objects-first projects have no classes: open the object list instead of an empty diagram
  const objectTabDecided = useRef(false)
  useEffect(() => {
    objectTabDecided.current = false
  }, [fs])
  useEffect(() => {
    if (objectTabDecided.current || !classModel.model || objects.length === 0 ||
        classModel.model.classes.some((c) => c.kind === 'actor' || c.kind === 'world')) return
    objectTabDecided.current = true
    setTab((now) => (now === 'classes' ? 'objects' : now))
  }, [classModel.model, objects])
  const stepping = useRef(false)
  // an event method glows when it is called; `act` runs every step, so it glows only while the world is paused and the pupil steps through it
  const trace = useTrace(runner, (row, frame) => {
    if (!frame) host.current?.flash(row.path, row.line)
    else if (stepping.current) host.current?.flash(row.path, row.line, 1500)
  })
  const classView = useClassPanelView()
  stepping.current = gf.state.active && gf.state.paused
  const taskChecks = useTaskChecks({ meta: metaApi.meta, setMeta: metaApi.setMeta, controller: gf.controller, facts: gf.state.facts, lines: gf.runnerState.lines, model: classModel.model, files: classModel.files, objects })
  // A program without tasks (imported, own, or new) gets a few ideas to build on, each ticking itself when done.
  const ideasWanted = !embedded && !workspace.readOnly && !collab && metaApi.loaded && metaApi.meta.tasks.length === 0 && !metaApi.meta.suggested
  useEffect(() => {
    if (!ideasWanted || !classModel.model || Object.keys(classModel.files).length === 0) return
    const ideas = suggestIdeas(classModel.model, classModel.files, lang, objects)
    if (ideas.length > 0) metaApi.setMeta({ ...metaApi.meta, tasks: ideas.map((i) => i.text), checks: ideas.map((i) => i.check), tasksDone: {}, suggested: true })
  }, [ideasWanted, classModel.model, classModel.files, objects, lang]) // bewusst schmal: nur diese Eingaben ändern das Ergebnis
  const languageState = useLanguage({
    language,
    runner,
    fs,
    session,
    host,
    installedVersion,
    configuredVersion: settings.miniworlds ?? versions?.latest ?? null,
    hasApiIndex: modelSupported,
    fileSignal: entries,
  })

  const files = useFileOps({ fs, session, entries, kind, refresh, metaApi, historyApi, loadSettings: loadSettingsNow, updateSettings })
  const history = useHistoryActions(fs, session, historyApi, refresh, !!collab && !collab.readOnly)
  restoreWorkedRef.current = (snapshot) => void history.restoreWorked(snapshot)
  const renameClassDialog = useRenameClass({ fs, session, kind, runner, classModel, metaApi, historyApi, refresh, onRenamed: classView.setPicked })
  const copyReport = useReport({ fs, session, runner, lang, settings, entries, apiIndex })

  const switchingUnavailable = program.launching || program.state.phase === 'stopping'
  async function switchView(next: ViewMode) {
    if (next === mode || switchingUnavailable) return
    if (program.busy) await program.stop()
    setMode(next)
  }

  async function changeVersion(version: string | null) {
    await program.stop()
    await updateSettings({ miniworlds: version })
  }

  /** "React to …": add the method for an event to a class (or show it when it is there already). */
  async function reactTo(info: ModelClass) {
    if (!session) return
    const actors = (classModel.model?.classes ?? []).filter((c) => c.kind === 'actor').map((c) => c.name)
    const built = await askEvent(info.kind === 'world' ? 'world' : 'actor', info.name, actors)
    if (!built) return
    setPane('editor')
    const existing = info.methods.find((m) => m.name === built.method)
    if (existing) {
      await session.open(info.file, { line: existing.line, column: 0, length: 0 })
      return void infoDialog(t('event.exists'), t('event.existsText', { method: built.method, name: info.name }))
    }
    await session.open(info.file, { line: info.line, column: 0, length: 0 })
    host.current?.insertBlock({ id: 'event', group: 'input', kind: 'method', code: built.code })
  }

  /** "React to …" for an object created in the source: attach a registered handler at the object's scope. */
  async function reactToObject(object: ModelObject) {
    if (!session) return
    const source = await session.readText(object.file)
    const currentObjects = parseObjects(source, object.file, objectKindOf)
    const current = currentObjects.find((o) => o.id === object.id && o.kind === object.kind)
    if (!current) return void infoDialog(t('blocks.button'), t('blocks.changed'))
    const actors = (classModel.model?.classes ?? []).filter((c) => c.kind === 'actor').map((c) => c.name)
    const targets = sensorTargets(source, current, currentObjects, objectKindOf)
    const worldMessageRegistration = apiIndex?.classes.World?.members.some((member) => member.name === 'register_message') ?? false
    const built = await askEvent(current.kind === 'world' ? 'world' : 'actor', current.name, actors, { sensorTargets: targets, worldMessageRegistration })
    if (!built) return
    if (source !== await session.readText(object.file)) return void infoDialog(t('blocks.button'), t('blocks.changed'))
    setPane('editor')
    const existing = current.handlers.find((h) => matchesHandler(h, built))
    if (existing) {
      await session.open(object.file, { line: existing.line, column: 0, length: 0 })
      return void infoDialog(t('event.exists'), t('event.existsText', { method: existing.name, name: object.name }))
    }
    await session.open(object.file, { line: object.line, column: 0, length: 0 })
    if (!host.current?.insertBlock({ id: 'event', group: 'input', kind: 'method', code: built.code, registration: built.registration }, object.id)) {
      void infoDialog(t('uml.actions.react'), t('objects.noInsertion', { name: object.name }))
    }
  }

  function openSource(path: string, line: number) {
    setPane('editor')
    void session?.open(path, { line, column: 0, length: 0 })
  }

  function insertMember(member: ApiMember) {
    if (!state.active?.endsWith('.py')) return void infoDialog(t('api.title'), t('api.noEditor'))
    setPane('editor')
    void host.current?.insertBlockWithPrompt({ id: 'api', group: 'move', kind: 'statement', code: snippetFor(member) }, t('api.title'))
  }

  function openSearch() {
    setTab('search')
    setPane('files')
    setSearchSignal((n) => n + 1)
  }

  function openHistory() {
    setTab('history')
    setPane('files')
    void historyApi.reload()
  }

  /** Run from the user's own action: on a narrow screen show what happens (the world and the console). */
  function runProgram(runMode: ViewMode = view): Promise<RunOutcome> {
    if (narrow) setPane('world')
    return program.run(runMode, () => historyApi.record('run'))
  }

  const canStartExperiment = !embedded && miniworldsSupported && view === 'program' && !!session && !switchingUnavailable
  async function startExperiment() {
    try {
      await switchView('miniworlds')
      await runProgram('miniworlds')
    } catch (error) {
      await reportError(error)
    }
  }

  // an embedded page may start a run long after this render, so the ref keeps the newest closure
  const runCurrent = useRef(runProgram)
  runCurrent.current = runProgram
  // before paint, not after: a `load` remounts this view, and the page may send `run` right after it was acknowledged
  useLayoutEffect(() => {
    registerProgram?.({ run: () => runCurrent.current(), stop: () => program.stop() })
    return () => registerProgram?.(null)
  }, [registerProgram, program.stop])

  function onKeyDown(event: KeyboardEvent) {
    const mod = event.ctrlKey || event.metaKey
    // typing yourself ends "follow"
    if (collab?.following != null && !mod && event.key.length === 1) collab.follow(null)
    if (mod && event.key === 'Enter') {
      event.preventDefault()
      if (program.busy && program.state.phase === 'booting') return // already queued; stopping would discard the start-up
      void (program.busy ? program.stop() : runProgram())
    } else if (mod && event.key.toLowerCase() === 's') {
      event.preventDefault()
      if (state.active) void session?.save(state.active)
    }
  }

  const memoryOnly = workspace.kind === 'memory' && !embedded && !serverStatus
  const conflict = session?.conflicts.values().next().value
  const showSplitters = !narrow

  return (
    <div
      class={dragging ? 'project dragging' : 'project'}
      onKeyDownCapture={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase() === 'f') {
          event.preventDefault()
          event.stopPropagation()
          openSearch()
        }
      }}
      onKeyDown={onKeyDown}
      onDragOver={(e) => {
        if (e.dataTransfer?.types.includes('Files')) {
          e.preventDefault()
          setDragging(true)
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false)
      }}
      onDrop={(e) => {
        setDragging(false)
        if (e.dataTransfer?.files.length) {
          e.preventDefault()
          void files.addFiles(e.dataTransfer.files)
        }
      }}
    >
      {state.failed.size > 0 && (
        <div class="notice error" role="alert">
          <span>{conflict ? t('save.conflict', { file: conflict }) : t('save.failed', { files: [...state.failed].join(', ') })}</span>
          {conflict ? <button type="button" onClick={async () => {
            if (await confirmDialog(t('save.loadDisk'), t('save.discardDraft', { file: conflict }), false)) {
              await session?.discardConflict(conflict).catch(reportError)
            }
          }}>{t('save.loadDisk')}</button> : <button type="button" class="primary" onClick={() => void session?.retryAll()}>
            {t('save.retry')}
          </button>}
          {onBackup && (
            <button type="button" onClick={() => void onBackup(session?.pendingTexts() ?? {})}>
              {t('save.backup')}
            </button>
          )}
        </div>
      )}
      <ProjectToolbar
        pythonSettingsOpen={pythonSettingsOpen}
        onClosePythonSettings={onClosePythonSettings}
        projectName={projectName}
        runner={runner}
        program={program}
        canRun={session !== null}
        onRun={() => void runProgram()}
        view={view}
        settings={settings}
        versions={versions}
        catalogStatus={catalogStatus}
        installedVersion={installedVersion}
        onChangeVersion={(v) => void changeVersion(v)}
        onShowPackages={() => setShowPackages(true)}
        reloadProblem={reloader.problem}
        onJump={(location) => void program.jumpTo(location)}
        narrow={narrow}
        pane={pane}
        onPane={setPane}
        memoryOnly={memoryOnly}
      />
      <main class="body" ref={panels.body} style={narrow ? undefined : panels.style} data-pane={narrow ? pane : undefined}>
        <Sidebar
          tab={tab}
          onTab={(next) => {
            setObjectFilter(null)
            setTab(next)
          }}
          available={available}
          onOpenHistory={openHistory}
          kind={kind}
          entries={entries}
          session={session}
          active={state.active}
          startFile={startFile}
          onSetStartFile={canSetStartFile ? (path) => void updateSettings({ entry: path }).catch(reportError) : undefined}
          dirty={state.dirty}
          collapsed={collapsed}
          onToggleCollapsed={toggleCollapsed}
          onSetCollapsed={setCollapsed}
          historyApi={historyApi}
          searchSignal={searchSignal}
          onOpenSearch={openSearch}
          onOpenFile={(path) => {
            setPane('editor')
            void session?.open(path)
          }}
          onNewFile={(prefill) => void files.newFile(prefill)}
          onNewClass={() => void files.newClass()}
          onNewClassHere={() => void files.newClass()}
          onAddFiles={files.addFiles}
          onRename={(path) => void files.renameEntry(path)}
          onDelete={(path) => void files.deleteEntry(path)}
          onOpenSnapshot={(snapshot) => void history.openSnapshot(snapshot)}
          onSaveVersion={() => void history.saveVersion()}
          onChanged={() => void refresh()}
          api={<ApiPanel index={apiIndex} start={apiStart} used={apiUsed} anchors={anchors} onInsert={insertMember} />}
          blocks={
            <BlocksPanel
              active={state.active}
              cursor={cursor}
              session={session}
              stateOf={(list) => host.current?.blockStates(list) ?? new Map()}
              onInsert={(block) => {
                setPane('editor')
                void host.current?.insertBlockWithPrompt(block)
              }}
            />
          }
          world={gf.state.active && <>
            <WorldStrip controller={gf.controller} state={gf.state} objects={tab === 'objects'} onInsert={(code) => host.current?.insertText(code)} />
            {gf.state.selected && <ActorCard key={gf.state.selected.handle} controller={gf.controller} state={gf.state} />}
          </>}
          objects={
            <ObjectPanel
              objects={objects}
              cursor={cursorObject}
              status={classModel.status}
              classFor={links.classFor}
              filter={objectFilter}
              onClear={() => setObjectFilter(null)}
              onClass={(info) => {
                classView.setPicked(info.name)
                linkedTarget.current = true
                setTab('classes')
              }}
              onSelect={(object, line) => openSource(object.file, line ?? object.line)}
              onReact={editable ? (object) => void reactToObject(object) : undefined}
            />
          }
          classes={
            <ClassPanel
              view={classView}
              fs={fs}
              editable={editable}
              objectsFor={links.objectsFor}
              onObjects={(info) => {
                setObjectFilter(info.name)
                linkedTarget.current = true
                setTab('objects')
              }}
              onSource={openSource}
              session={session}
              entries={entries}
              kind={kind}
              classModel={classModel}
              gf={gf}
              metaApi={metaApi}
              cursor={cursor}
              stale={stale}
              fired={trace.fired}
              refresh={refresh}
              onNewClass={(base) => void files.newClass(base)}
              onRenameClass={(info) => void renameClassDialog(info)}
              onReact={(info) => void reactTo(info)}
              onStartWorld={canStartExperiment ? () => void startExperiment() : undefined}
              experimenting={view === 'miniworlds'}
            />
          }
        />
        {showSplitters && <Splitter panel="sidebar" value={panels.current('sidebar')} onResize={(px) => panels.resize('sidebar', px)} onReset={() => panels.reset('sidebar')} />}
        <EditorPane
          savedLabel={serverStatus ?? t(workspace.readOnly ? 'status.readOnly' : memoryOnly ? 'status.temporary' : 'status.saved')}
          fs={fs}
          session={session}
          state={state}
          mount={mount}
          host={host}
          language={language}
          languageState={languageState}
          problems={problems}
          embedded={embedded}
          memoryOnly={memoryOnly}
          historyOpen={tab === 'history'}
          onOpenHistory={openHistory}
        />
        {showSplitters && <Splitter panel="world" value={panels.current('world')} onResize={(px) => panels.resize('world', px)} onReset={() => panels.reset('world')} />}
        <WorldPanel
          name={projectName}
          visible={!narrow || pane === 'world'}
          runner={runner}
          trace={trace}
          mode={{ view, supported: miniworldsSupported, switchingUnavailable, onChange: (v) => void switchView(v), autoReload, onAutoReload: setAutoReload }}
          remote={collab ? { ...remoteConsoles, onSeen: (id) => collab.markRunSeen(id), onClear: (id) => collab.clearRun(id) } : undefined}
          onReport={() => void copyReport()}
          onTryExperiment={canStartExperiment ? () => void startExperiment() : undefined}
          inspectorInSidebar={(tab === 'classes' || tab === 'objects') && (!narrow || pane === 'files')}
          onJump={(loc) => {
            setPane('editor') // a link in the console: show the line it points to
            void program.jumpTo(loc)
          }}
          tasks={{
            items: metaApi.meta.tasks,
            done: metaApi.meta.tasksDone,
            onToggle: taskChecks.toggle,
            hasCheck: taskChecks.hasCheck,
            tips: taskChecks.tips,
            ideas: metaApi.meta.suggested === true,
          }}
          miniworlds={
            view === 'miniworlds'
              ? { controller: gf.controller, state: gf.state, onReset: () => void program.run(), onInsert: (code) => host.current?.insertText(code) }
              : undefined
          }
        />
      </main>
      {dragging && <div class="drop-hint">{t('files.dropHint')}</div>}
      {history.viewing && (
        <HistoryDialog
          snapshot={history.viewing.snapshot}
          old={history.viewing.old}
          current={history.viewing.current}
          onRestoreFile={(path) => void history.restoreOne(path)}
          onRestoreAll={() => void history.restoreEverything()}
          onLabel={() => void history.labelVersion((history.viewing as NonNullable<typeof history.viewing>).snapshot)}
          onRemove={() => void history.removeVersion((history.viewing as NonNullable<typeof history.viewing>).snapshot)}
          onClose={history.close}
        />
      )}
      {showPackages && (
        <PackagesDialog
          packages={settings.packages}
          install={async (requirement) => runner.install(requirement, await runtimeConfig(settings, catalog, fs))}
          onChange={(packages) => void updateSettings({ packages })}
          onClose={() => setShowPackages(false)}
        />
      )}
    </div>
  )
}
