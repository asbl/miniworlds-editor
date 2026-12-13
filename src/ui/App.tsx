import type { ComponentChildren } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { DEFAULT_CONFIG, type AppConfig } from '../config/appConfig'
import { registerServiceWorker, type PwaHandle } from '../pwa/register'
import { LANGS, LANG_NAMES, type Lang, getLang, setLang, t, useLang } from '../i18n'
import type { ProjectStore, Workspace } from '../workspace'
import { isLowMemory } from '../config/memory'
import { createBrowserLanguageService } from '../language/browser'
import type { LanguageService } from '../language/service'
import { Catalog } from '../packages/catalog'
import { browserKeyValue } from '../project/settings'
import { createBrowserRunner } from '../runtime/browser'
import type { Runner } from '../runtime/runner'
import licenseText from '../../LICENSE?raw'
import { ContextMenuHost } from './ContextMenu'
import { confirmDialog, DialogHost, infoDialog, openDialog } from './dialogs'
import { launchedProject, parseLaunch, rememberLaunched, withoutLaunch, type Launch } from './launch'
import { MAX_ZIP_BYTES } from '../project/zip'
import { dragHasFiles, droppedFolders, fromFileList } from '../project/folder'
import { createFromTemplate, TEMPLATES } from '../templates'
import { loadPreferences, savePreferences, type Preferences, usePreferences } from './preferences'
import { LoadingBanner } from './LoadingBanner'
import { ClassroomCheck } from './ClassroomCheck'
import { Menu, type MenuItem } from './Menu'
import { GitDialog } from './GitDialog'
import type { GitOperationOptions } from '../git/network'
import type { Connection, Credentials } from '../git/repository'
import { FIRST_REMINDER_MS, loadBackupRecord, saveBackupRecord, shouldRemind, storageLow } from './backup'
import { hasSeenWelcome, markWelcomeSeen } from './welcome/firstRun'
import { ImportGuide, Welcome, type ImportActions } from './welcome/Welcome'
import { ProjectView } from './ProjectView'
import { ProjectTabs, tryEdit, viewerWorkspace, type EditLease } from './projectTabs'
import { ltiAssertion, withoutLti } from '../backend/lti'
import { BackendProjects, type BackendConnection } from '../backend/projects'
import { statusLabels } from '../backend/statusLabels'
import { collectOfferPayload, openOfferPopup, respondToOfferPopup } from '../backend/offer'
import { BackendPanel } from '../backend/BackendPanel'
import type { Collab } from '../collab/collab'
import { History } from '../history/history'
import { readTexts } from '../history/restore'
import { CollabDialog } from '../collab/CollabDialog'
import { CODE_HOURS, inviteInLink, publishCode, resolveCode } from '../collab/code'
import { parseShortCode } from '../collab/crypto'
import { useCollabInfo } from '../collab/useCollabInfo'
import { knownPaths, rememberKnown, rememberName, rememberRoom, savedName, savedRoom } from '../collab/storage'
import { roomProject } from '../collab/project'
import { cleanName, deserializeInvite, newInvite, parseInviteHash, serializeInvite, type CollabFailure, type Invite } from '../collab/shared'
import { collectShareContext, type ShareContext } from '../share/collect'
import { ShareDialog } from '../share/ShareDialog'
import { isPlayHash } from '../share/payload'
import { hasLegacyLink, importLegacyLink } from '../share/legacy'
import {
  createStarterProject,
  createTemplateProject,
  duplicateProject,
  exportProjectZip,
  importProjectFolder,
  importProjectDropped,
  importProjectFiles,
  importProjectFolders,
  importProjectZip,
  lastProject,
  uniqueProjectName,
  promptDeleteProject,
  promptNewProject,
  promptRenameProject,
  promptConvertToClasses,
  checkProject,
  rememberProject,
} from './projectOps'

interface AppProps {
  store: ProjectStore
  config?: AppConfig
  runner?: Runner
  catalog?: Catalog
  language?: LanguageService
}

export function App({ store, config = DEFAULT_CONFIG, runner: injected, catalog: injectedCatalog, language: injectedLanguage }: AppProps) {
  const backend = useMemo(() => config.backendUrl ? new BackendProjects(store, config.backendUrl) : null, [store, config.backendUrl])
  const [backendDialog, setBackendDialog] = useState<'claim' | 'password' | null>(null)
  const [backendConnection, setBackendConnection] = useState<BackendConnection | null>(null)
  const runner = useMemo(() => injected ?? createBrowserRunner(config.pyodideBase, config.miniworldsIndex), [injected, config.pyodideBase, config.miniworldsIndex])
  const language = useMemo(() => injectedLanguage ?? createBrowserLanguageService(config.pyodideBase, isLowMemory(config.lowMemory), config.miniworldsIndex), [injectedLanguage, config.pyodideBase, config.lowMemory, config.miniworldsIndex])
  const catalog = useMemo(() => injectedCatalog ?? new Catalog(browserKeyValue(), undefined, config.miniworldsIndex), [injectedCatalog, config.miniworldsIndex])
  useLang()
  const preferences = usePreferences()
  /** Classes of an imported program get files of their own (`docs/klassen-split.md`); opt-in. */
  const splitOnImport = preferences.splitImport === true
  useEffect(() => {
    document.documentElement.dataset.appearance = preferences.appearance
    document.documentElement.dataset.codeTheme = preferences.codeTheme
  }, [preferences.appearance, preferences.codeTheme])
  const [gitDialog, setGitDialog] = useState<'project' | 'clone' | null>(null)
  const [revision, setRevision] = useState(0)
  const [name, setName] = useState<string | null>(null)
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const flush = useRef<(() => Promise<void>) | null>(null)
  const pendingTexts = useRef<(() => Record<string, string>) | undefined>(undefined)
  const zipInput = useRef<HTMLInputElement>(null)
  const folderInput = useRef<HTMLInputElement>(null)
  const [update, setUpdate] = useState<PwaHandle | null>(null)
  const [sharing, setSharing] = useState<ShareContext | null>(null)
  /** Working together: the session of the open project, the project as stored (without the room), and what the UI shows. */
  const [collab, setCollab] = useState<Collab | null>(null)
  const collabRef = useRef<Collab | null>(null)
  const plainWorkspace = useRef<Workspace | null>(null)
  const nameRef = useRef<string | null>(null)
  const [collabOpen, setCollabOpen] = useState(false)
  /** `connecting`: the project joins its room again in the background. */
  const [collabNote, setCollabNote] = useState<'connecting' | null>(null)
  /** Something the person must know (a refusal, files that were deleted, a file that is too big). */
  const [collabAlert, setCollabAlert] = useState<string | null>(null)
  const [collabAvailable, setCollabAvailable] = useState(false)
  const collabInfo = useCollabInfo(collab)
  const filesInput = useRef<HTMLInputElement>(null)
  const [pythonSettingsOpen, setPythonSettingsOpen] = useState(false)
  /** The card for a first visit, or the import choices (from the menu). */
  const [overlay, setOverlay] = useState<'welcome' | 'import' | null>(null)
  /** The project made for a first visit; replaced when the visitor picks a template or imports a program. */
  const firstProject = useRef<string | null>(null)
  /** The project made on a visit that a `?zip=`/`?template=` link started; replacing it does not ask about exporting. */
  const launchStarter = useRef<string | null>(null)
  /** That project while the code dialog of a first visit is up (welcome card or `?project-code=1`): removed once a code is accepted. */
  const codeStarter = useRef<string | null>(null)
  /** The reminder that the project lives only on this device. */
  const storageWarned = useRef(false)
  const [backupNote, setBackupNote] = useState<'hint' | 'full' | null>(null)
  /** The same project is open in another tab (presence via BroadcastChannel): editing in both would overwrite work. */
  const [otherTab, setOtherTab] = useState(false)
  const [otherTabDismissed, setOtherTabDismissed] = useState(false)
  const lease = useRef<EditLease | null>(null)
  const [viewer, setViewer] = useState(false)
  const temporary = workspace?.kind === 'memory' && !backendConnection
  useEffect(() => () => lease.current?.release(), [])
  useEffect(() => registerServiceWorker((handle) => setUpdate(handle)), [])

  // a second tab on the same project can overwrite what is typed in this one: make that visible
  useEffect(() => {
    setOtherTab(false)
    setOtherTabDismissed(false)
    // a shared project (relay) and the memory fallback are either synchronised or tab-local
    if (!name || workspace?.kind === 'memory' || collab) return
    const tabs = new ProjectTabs(name, setOtherTab)
    tabs.start()
    return () => tabs.dispose()
  }, [name, workspace?.kind, collab])

  // the menu entry exists only where a relay is set up and answers
  useEffect(() => {
    setCollabAvailable(false)
    if (!config.collabUrl) return
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 4000)
    fetch(`${config.collabUrl.replace(/^ws/, 'http')}/health`, { signal: controller.signal, cache: 'no-store' })
      .then((res) => setCollabAvailable(res.ok))
      .catch(() => {})
      .finally(() => clearTimeout(timer))
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [config.collabUrl])

  // after a while of work in a project that was never backed up (or not for a week): say where the project lives
  useEffect(() => {
    if (!name || backendConnection || workspace?.kind === 'memory' || !shouldRemind(loadBackupRecord(), Date.now())) return
    const timer = setTimeout(() => setBackupNote((now) => now ?? 'hint'), FIRST_REMINDER_MS)
    return () => clearTimeout(timer)
  }, [name, workspace, backendConnection])

  // nearly full browser storage: saving would fail soon, so say it before work is lost (and offer the same backup)
  useEffect(() => {
    if (!name || backendConnection || workspace?.kind === 'memory' || !navigator.storage?.estimate) return
    let stopped = false
    const check = () =>
      void navigator.storage.estimate().then((estimate) => {
        if (stopped || storageWarned.current || !storageLow(estimate)) return
        storageWarned.current = true // once per visit: "later" must mean later
        setBackupNote('full')
      }, () => {})
    const first = setTimeout(check, 20_000)
    const timer = setInterval(check, 5 * 60_000)
    return () => {
      stopped = true
      clearTimeout(first)
      clearInterval(timer)
    }
  }, [name, workspace, backendConnection])

  async function backup() {
    await flush.current?.()
    await exportProjectZip(store, current)
    saveBackupRecord(Date.now())
    // The browser does not report whether the download was saved or cancelled.
    setBackupNote(null)
  }

  /** What "Jetzt speichern" in the account menu shows on the button for a moment (saving is automatic, but visible on request). */
  const [saveNote, setSaveNote] = useState<'saving' | 'saved' | 'failed' | null>(null)
  const saveNoteTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  async function saveNow() {
    if (saveNote === 'saving' || temporary || workspace?.readOnly) return
    setSaveNote('saving')
    try {
      await flush.current?.()
      await backendConnection?.sync()
      setSaveNote(backendConnection && backendConnection.status !== 'saved' ? 'failed' : 'saved')
    } catch {
      setSaveNote('failed')
    }
    if (saveNoteTimer.current) clearTimeout(saveNoteTimer.current)
    saveNoteTimer.current = setTimeout(() => setSaveNote(null), 2500)
  }
  // the account menu shows the server status; it changes without App re-rendering (the panel subscribes already).
  // A dedicated tick: `revision` is the ProjectView key and must not remount the editor on every sync.
  const [, setConnTick] = useState(0)
  useEffect(() => backendConnection?.subscribe(() => setConnTick((n) => n + 1)), [backendConnection])

  async function emergencyBackup(project: string, pending: Record<string, string>) {
    try {
      await exportProjectZip(store, project, pending)
      saveBackupRecord(Date.now())
      setBackupNote(null)
    } catch (error) {
      await infoDialog(t('dialog.error'), error instanceof Error ? error.message : String(error))
    }
  }

  async function reportReloadFailure() {
    const project = nameRef.current
    await openDialog({
      title: t('dialog.error'),
      message: t('save.failedReload'),
      info: true,
      extra: project ? [{
        label: t('backup.button'),
        close: true,
        onClick: () => void emergencyBackup(project, pendingTexts.current?.() ?? {}),
      }] : undefined,
    })
  }

  async function reloadAfterSave() {
    try {
      await flush.current?.()
      location.reload()
    } catch {
      await reportReloadFailure()
    }
  }

  /** New projects pin the newest known engine version (so the update warning can work later). Offline: unpinned. */
  async function newestVersion(): Promise<string | null> {
    await Promise.race([catalog.load(), new Promise((resolve) => setTimeout(resolve, 2000))])
    return catalog.data?.latest ?? null
  }

  async function show(next: string, create = true, release = false) {
    await flush.current?.()
    await backendConnection?.sync()
    const local = await store.open(next, create)
    await endSession()
    const invite = config.collabUrl ? deserializeInvite(savedRoom(next)) : null
    const needsLease = local.kind === 'opfs' && !invite && !!navigator.locks
    const acquired = !needsLease || release ? null : lease.current?.project === next ? lease.current : await tryEdit(next, navigator.locks)
    const viewing = needsLease && !acquired
    if (viewing && viewer && next === name && !release) return infoDialog(t('status.readOnly'), t('project.tabBusy'))
    let connection: BackendConnection | null = null
    try {
      if (backend && !viewing) connection = await backend.open(next, local)
    } catch (error) {
      if (acquired !== lease.current) acquired?.release()
      throw error
    }
    if (connection?.client.token && !connection.dirty) {
      try { connection = await backend!.resume(next) } catch { /* local draft remains available; saving rechecks authorization and revision */ }
    }
    if (lease.current !== acquired) lease.current?.release()
    lease.current = acquired
    const ws = viewing ? viewerWorkspace(local) : connection?.workspace ?? local
    setViewer(viewing)
    setSaveNote(null)
    setOtherTabDismissed(false)
    setBackendConnection(connection)
    rememberProject(next)
    plainWorkspace.current = ws
    nameRef.current = next
    setWorkspace(ws)
    setName(next)
    closeOverlay()
    // a project that was shared when it was closed joins its room again (in the background: the project is usable at once)
    if (!connection && invite && config.collabUrl) void connect(next, ws, invite, savedName() || t('collab.you'), { quiet: true })
  }

  /** Leave the session of the project that is open (the stored project stays). */
  async function endSession() {
    const old = collabRef.current
    collabRef.current = null
    setCollab(null)
    setCollabNote(null)
    await old?.leave()
  }

  const reasonText = (failure: CollabFailure | null) => t(`collab.err.${failure ?? 'network'}` as 'collab.err.network')

  /**
   * Join the room of `invite` with the project `project` (its files are merged into the room, the room's files win) and show
   * the shared project. `quiet`: a reconnect after opening, whose failure is a note instead of an error. `adopt`: the project
   * was not shown yet (an invitation link); it is shown once the room let us in. Returns why not, or null.
   */
  async function connect(project: string, ws: Workspace, invite: Invite, person: string, how: { quiet?: boolean; adopt?: boolean } = {}): Promise<CollabFailure | null> {
    if (!config.collabUrl) return 'network'
    if (how.quiet) setCollabNote('connecting')
    const { Collab } = await import('../collab/collab') // Yjs only loads when somebody works together
    const session = new Collab({
      invite,
      name: person,
      url: config.collabUrl,
      known: knownPaths(project),
      onKnown: (paths) => rememberKnown(project, paths),
    })
    session.onShrunk = (path, before, after) => setCollabAlert(t('collab.shrunk', { path, before: (before / 1048576).toFixed(1), after: (after / 1048576).toFixed(1) }))
    session.onSkipped = (path, bytes) => setCollabAlert(t('collab.tooBigFile', { path, size: (bytes / 1048576).toFixed(1) }))
    // the room's files win over the ones here: what this project had before is kept in its history
    if (ws.history && !how.quiet) {
      try {
        await new History(ws.history).record(await readTexts(ws.fs, null), 'before-join')
      } catch {
        /* a safety net only */
      }
    }
    const fs = await session.join(ws.fs, how.quiet ? 5000 : 8000).catch(() => null)
    const stale = !how.adopt && nameRef.current !== project
    if (!fs || stale) {
      const failure = session.failure
      await session.leave()
      if (how.quiet && !stale) {
        setCollabNote(null)
        setCollabAlert(`${t('collab.rejoinFailed')} ${reasonText(failure)}`)
      }
      return fs ? null : failure ?? 'network'
    }
    await flush.current?.() // what was typed on the plain project meanwhile goes to disk before the shared project takes over
    await collabRef.current?.leave()
    lease.current?.release()
    lease.current = null
    setViewer(false)
    if (how.adopt) {
      plainWorkspace.current = ws
      nameRef.current = project
      rememberProject(project)
    }
    collabRef.current = session
    rememberRoom(project, serializeInvite(invite))
    // project, workspace and session change together: a view that is still open on the old project must not outlive it
    setCollab(session)
    setCollabNote(null)
    setWorkspace({ ...ws, fs })
    if (how.adopt) setName(project)
    if (session.removedOnJoin.length > 0) setCollabAlert(t('collab.deletedOnJoin', { files: session.removedOnJoin.join(', ') }))
    return null
  }

  async function startCollab(person: string) {
    const who = cleanName(person)
    rememberName(who)
    rememberKnown(current, null)
    const failure = await connect(current, plainWorkspace.current as Workspace, newInvite(), who)
    if (failure) await infoDialog(t('collab.title'), reasonText(failure))
  }

  async function stopCollab() {
    const project = current
    await flush.current?.()
    await endSession()
    rememberRoom(project, null)
    rememberKnown(project, null)
    setCollabOpen(false)
    await show(project, false)
    setCollabNote(null)
    void infoDialog(t('collab.title'), t('collab.left'))
  }

  /** An invitation link: a project of its own for the room, so that the person's other projects stay untouched. */
  async function joinRoom(invite: Invite) {
    if (!config.collabUrl) return void (await infoDialog(t('collab.joinTitle'), t('collab.unavailable')))
    const project = await roomProject(store, invite)
    const values = await openDialog({
      title: t('collab.joinTitle'),
      message: t('collab.joinText', { code: invite.room, project }) + (invite.readOnly ? ` ${t('collab.readOnly')}` : ''),
      submit: 'dialog.ok',
      fields: [{ kind: 'text', key: 'name', label: t('collab.name'), initial: savedName() }],
    })
    if (!values) return
    const who = cleanName(String(values.name))
    rememberName(who)
    await flush.current?.()
    const existed = await store.exists(project)
    const ws = await store.open(project)
    const failure = await connect(project, ws, invite, who, { adopt: true })
    if (failure) {
      if (!existed) await store.remove(project).catch(() => {})
      return void (await infoDialog(t('collab.joinTitle'), reasonText(failure)))
    }
    await dropStarter(project)
  }

  /** "Join" in the dialog: a short code or a pasted link. Returns what is wrong, or null (then the dialog closes and the join goes on). */
  async function joinByCode(text: string): Promise<string | null> {
    if (!config.collabUrl) return t('collab.unavailable')
    let invite = inviteInLink(text)
    if (!invite) {
      const code = parseShortCode(text)
      if (!code) return t('collab.join.invalid')
      try {
        invite = await resolveCode(config.collabUrl, code)
      } catch (error) {
        return t(error instanceof Error && error.message === 'tooMany' ? 'collab.code.tooMany' : 'collab.join.failed')
      }
      if (!invite) return t('collab.join.notFound', { hours: CODE_HOURS })
    }
    setCollabOpen(false)
    void joinRoom(invite)
    return null
  }

  async function makeCode(): Promise<{ code: string } | { error: string }> {
    const session = collabRef.current
    if (!session || !config.collabUrl) return { error: t('collab.code.failed') }
    try {
      const code = await publishCode(config.collabUrl, session.invite)
      session.shortCode = { code, until: Date.now() + CODE_HOURS * 3600_000 }
      return { code }
    } catch (error) {
      return { error: error instanceof Error && error.message === 'tooMany' ? t('collab.code.tooMany') : t('collab.code.failed') }
    }
  }

  function closeOverlay() {
    setOverlay(null)
  }

  /** The untouched project of a first visit makes room for what the visitor chose instead (a template, an import). */
  async function dropStarter(keep: string) {
    const unused = firstProject.current
    firstProject.current = null
    if (!unused || unused === keep) return
    await store.remove(unused).catch(() => {})
  }

  /** A link that opens a task (`?template=`, `?zip=`): the project is made once, the same link later opens it again. */
  async function openLaunch(launch: Launch) {
    if (launch.lang) setLang(launch.lang, false) // for this visit only: a link must not change the visitor's saved language
    const source = launch.template ? `template:${launch.template}` : `zip:${launch.zip}`
    const known = launchedProject(source)
    if (known && (await store.exists(known))) return show(known)
    if (launch.template) {
      const template = TEMPLATES.find((x) => x.id === launch.template)
      if (!template) return void (await infoDialog(t('launch.title'), t('launch.unknown', { id: launch.template })))
      const text = template.text[getLang()] ?? template.text.de
      const name = await uniqueProjectName(store, launch.name ?? text.title)
      await createFromTemplate((await store.open(name)).fs, { template, lang: getLang(), name, miniworlds: await newestVersion() })
      rememberLaunched(source, name)
      return show(name)
    }
    const address = new URL(launch.zip as string)
    // A program that is still open in the editor gets replaced by the example: offer to export it first.
    const currentName = nameRef.current
    if (currentName && currentName !== launchStarter.current) {
      const proceed = await openDialog({
        title: t('launch.replaceTitle'),
        message: t('launch.replace', { name: currentName }),
        warning: true,
        submit: 'launch.continue',
        extra: [
          {
            label: t('launch.exportNow'),
            finish: true,
            onClick: () => {
              void (async () => {
                await flush.current?.()
                await exportProjectZip(store, currentName)
              })().catch(() => {})
            },
          },
        ],
      })
      if (!proceed) return
    }
    if (!(await confirmDialog(t('launch.title'), t('launch.confirm', { host: address.host }), false))) return
    let bytes: ArrayBuffer
    try {
      const response = await fetch(address.href)
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      bytes = await response.arrayBuffer()
      if (bytes.byteLength > MAX_ZIP_BYTES) throw new Error('too large')
    } catch (error) {
      return void (await infoDialog(t('launch.title'), t('launch.failed', { reason: error instanceof Error ? error.message : String(error) })))
    }
    const file = new File([bytes], `${launch.name ?? decodeURIComponent(address.pathname.split('/').pop() || '').replace(/\.zip$/i, '') ?? ''}.zip`)
    const name = await importProjectZip(store, file, { split: splitOnImport })
    if (name) {
      rememberLaunched(source, name)
      await show(name)
    }
  }

  // First start: reopen the last project, else the first one, else create a starter project; then open the task of the link.
  useEffect(() => {
    void (async () => {
      // A Moodle start must be handled before anything is opened: otherwise the editor would briefly show
      // the last project on this device (shared computers!) until the assertion is exchanged.
      const assertion = ltiAssertion(location.hash)
      if (assertion) history.replaceState(null, '', location.pathname + location.search + withoutLti(location.hash))
      if (backend && assertion) {
        closeOverlay()
        try {
          const result = await backend.claimExternal(assertion)
          setBackendDialog(null)
          await show(result.name)
        } catch {
          // Never fall back to the last project. A fresh starter is neutral; then ask for the code.
          // No version lookup here: the dialog should appear at once, even on a slow network.
          const neutral = await uniqueProjectName(store, t('project.untitled'))
          await createStarterProject(store, neutral, 'project', null)
          codeStarter.current = neutral
          await show(neutral)
          setBackendDialog('claim')
        }
        return
      }
      // an older kind of project link (`#project=…`, handed out before the play links): open it as a copy of its own
      const legacy = hasLegacyLink(location.hash) ? location.hash : null
      const joinCode = parseInviteHash(location.hash)
      if (joinCode) history.replaceState(null, '', location.pathname + location.search)
      const launch = legacy ? null : parseLaunch(location.search, location.href)
      if (legacy) history.replaceState(null, '', location.pathname + location.search)
      else if (launch) history.replaceState(null, '', withoutLaunch(location.href)) // a reload must not repeat the task
      let legacyFailed = false
      if (legacy) {
        try { await show(await importLegacyLink(store, legacy)); return } catch { legacyFailed = true }
      }
      await backend?.sweep().catch(() => [])
      const list = await store.list()
      const wanted = lastProject()
      if (wanted && list.includes(wanted)) await show(wanted)
      else if (list[0]) await show(list[0])
      else {
        const first = t('project.untitled')
        await createStarterProject(store, first, 'project', await newestVersion())
        await show(first)
        // somebody who has never been here: say what to do first (not for a link that brings its own task)
        if (joinCode) firstProject.current = first // replaced by the project of the room
        else if (launch) launchStarter.current = first // replaced by the task of the link
        else if (!hasSeenWelcome()) {
          firstProject.current = first
          markWelcomeSeen()
          setOverlay('welcome')
        }
      }
      if (joinCode) await joinRoom(joinCode).catch((error) => infoDialog(t('dialog.error'), error instanceof Error ? error.message : String(error)))
      if (legacyFailed) await infoDialog(t('dialog.error'), t('share.legacyFailed'))
      else if (launch) await openLaunch(launch).catch((error) => infoDialog(t('dialog.error'), error instanceof Error ? error.message : String(error)))
      if (backend && !assertion && new URLSearchParams(location.search).get('project-code') === '1') {
        codeStarter.current = firstProject.current // a first visit by this link: as with the tile on the welcome card
        firstProject.current = null
        closeOverlay(); setBackendDialog('claim')
        const url = new URL(location.href); url.searchParams.delete('project-code'); history.replaceState(null, '', url.pathname + url.search + url.hash)
      }
    })()
    // bewusst schmal: diese Eingaben ändern das Ergebnis, alles andere ist stabil oder kommt über eine Ref
  }, [store])

  /** After a code or an assertion was accepted: the untouched starter project of a first visit goes away. */
  async function starterClaimed() {
    const unused = codeStarter.current
    codeStarter.current = null
    if (!unused) return
    await store.remove(unused).catch(() => {})
  }

  /** A new project from an import or a template: show it, and let it replace the untouched project of a first visit. */
  async function showMade(made: string | null) {
    if (!made) return
    await flush.current?.()
    await show(made)
    await dropStarter(made)
  }

  const importActions: ImportActions = {
    pickFolder: () => folderInput.current?.click(),
    pickZip: () => zipInput.current?.click(),
    pickFiles: () => filesInput.current?.click(),
    dropFiles: (files) => {
      closeOverlay()
      guarded(async () => showMade(await importProjectDropped(store, files, { split: splitOnImport })))()
    },
    split: () => splitOnImport,
    onSplit: (value) => savePreferences({ ...preferences, splitImport: value }),
  }

  // A game link pasted into the address bar of an open editor only changes the part after `#`: the page does not reload by
  // itself. Save the work, then reload, so that the play page opens (the editor's own copy is untouched).
  useEffect(() => {
    const changed = (event: HashChangeEvent) => {
      const joinCode = parseInviteHash(location.hash)
      if (joinCode) {
        history.replaceState(null, '', location.pathname + location.search)
        void joinRoom(joinCode).catch((error) => infoDialog(t('dialog.error'), error instanceof Error ? error.message : String(error)))
        return
      }
      if (hasLegacyLink(location.hash)) {
        const hash = location.hash
        history.replaceState(null, '', location.pathname + location.search)
        void (async () => {
          try {
            await flush.current?.()
            await show(await importLegacyLink(store, hash))
          } catch { await infoDialog(t('dialog.error'), t('share.legacyFailed')) }
        })()
        return
      }
      if (!isPlayHash(location.hash)) return
      void (async () => {
        try {
          await flush.current?.()
          location.reload()
        } catch {
          if (location.href === event.newURL) history.replaceState(null, '', event.oldURL)
          await reportReloadFailure()
        }
      })()
    }
    window.addEventListener('hashchange', changed)
    return () => window.removeEventListener('hashchange', changed)
    // bewusst schmal: diese Eingaben ändern das Ergebnis, alles andere ist stabil oder kommt über eine Ref
  }, [store])

  const guarded = (action: () => Promise<void>) => () =>
    void action().catch((error) => infoDialog(t('dialog.error'), error instanceof Error ? error.message : String(error)))

  const current = name as string
  const projectItems = [
    ...(backend ? [{ label: t('project.openWithCode'), highlighted: true, onSelect: () => setBackendDialog('claim') }] : []),
    { label: t('project.new'), onSelect: guarded(async () => { await flush.current?.(); const n = await promptNewProject(store, catalog.data?.latest ?? null); if (n) await show(n) }) },
    { label: t('project.open'), onSelect: guarded(async () => {
      const options = (await store.list()).map((project) => ({ value: project, label: project }))
      const choice = await openDialog({
        title: t('project.open.title'),
        fields: [{ kind: 'radio', key: 'project', label: t('project.open.label'), initial: current, options }],
        submit: 'project.open.title',
      })
      if (typeof choice?.project === 'string' && choice.project !== current && options.some(({ value }) => value === choice.project)) {
        try {
          await show(choice.project, false)
        } catch (error) {
          if (!(error instanceof DOMException) || error.name !== 'NotFoundError') throw error
          await infoDialog(t('project.open.title'), t('project.open.missing', { name: choice.project }))
        }
      }
    }) },
    { label: t('project.importHelp'), onSelect: () => setOverlay('import') },
    { label: t('project.share'), divider: true, onSelect: guarded(async () => { await flush.current?.(); setSharing(await collectShareContext(await store.open(current), current, browserKeyValue())) }) },
    ...(backend ? [{ label: t('project.offer'), onSelect: guarded(async () => {
      await flush.current?.()
      const popup = openOfferPopup(backend.base)
      if (!popup) { await infoDialog(t('dialog.error'), t('project.offerPopupBlocked')); return }
      const ws = await store.open(current)
      respondToOfferPopup(popup, backend.base, () => collectOfferPayload(ws, current))
    }) }] : []),
    { label: t('backup.button'), onSelect: guarded(backup) },
    // a project the backend holds is named and removed there; repeating it here would only fail
    ...(backendConnection || viewer ? [] : [
      { label: t('project.rename'), divider: true, onSelect: guarded(async () => { await flush.current?.(); const n = await promptRenameProject(store, current); if (n) await show(n) }) },
    ]),
    { label: t('project.duplicate'), divider: !!backendConnection, onSelect: guarded(async () => { await flush.current?.(); await show(await duplicateProject(store, current)) }) },
    ...(backendConnection || viewer ? [] : [{
      label: t('project.delete'),
      onSelect: guarded(async () => {
        if (!(await promptDeleteProject(store, current))) return
        const rest = await store.list()
        if (rest[0]) await show(rest[0])
        else {
          const starter = t('project.untitled')
          await createStarterProject(store, starter, 'project', await newestVersion())
          await show(starter)
        }
      }),
    }]),
    { label: t('project.tools'), heading: true, onSelect: () => {} },
    { label: t('project.check'), onSelect: guarded(async () => {
      if (!workspace) return
      await flush.current?.()
      // a correction writes behind the open tabs: show the project anew, as after the class conversion
      if (await checkProject(workspace, current, { force: true }) > 0) setRevision((v) => v + 1)
    }) },
    ...(!workspace?.readOnly ? [{ label: t('project.convert'), onSelect: guarded(async () => {
      if (!workspace) return
      if (collab) {
        await infoDialog(t('project.convert.title'), t('project.convert.shared'))
        return
      }
      await flush.current?.()
      if (await promptConvertToClasses(workspace, current)) setRevision((v) => v + 1)
    }) }] : []),
    { label: t('python.menu'), divider: true, onSelect: () => setPythonSettingsOpen(true) },
    { label: t('welcome.reopen'), onSelect: () => setOverlay('welcome') },
  ]

  async function cloneRepository(connection: Connection, credentials: Credentials, options: GitOperationOptions) {
    const { Repository } = await import('../git/repository')
    const base = new URL(connection.url).pathname.split('/').filter(Boolean).pop()?.replace(/\.git$/, '') || 'Repository'
    const next = await uniqueProjectName(store, base)
    const target = await store.open(next)
    try {
      await Repository.create(target, connection, true, credentials, options)
      options.signal?.throwIfAborted()
    }
    catch (error) { await store.remove(next); throw error }
    await show(next)
  }

  async function openPreferences() {
    const current = loadPreferences()
    const values = await openDialog({
      title: t('prefs.title'),
      message: t('prefs.hint'),
      body: <div class="settings-legal">
        {workspace && name && <ClassroomCheck config={config} workspace={workspace} project={name} catalog={catalog} flush={() => flush.current?.() ?? Promise.resolve()} />}
        <details><summary>{t('prefs.imprint')}</summary><p class="legal-text">{config.imprint}</p></details>
        <details><summary>{t('prefs.license')}</summary><pre class="legal-text">{licenseText}</pre></details>
      </div>,
      fields: [
        { kind: 'select', key: 'lang', label: t('lang.label'), initial: getLang(), options: LANGS.map(value => ({ value, label: LANG_NAMES[value] })) },
        { kind: 'select', key: 'appearance', label: t('prefs.appearance'), initial: current.appearance, options: [
          { value: 'system', label: t('prefs.system') }, { value: 'light', label: t('prefs.light') }, { value: 'dark', label: t('prefs.dark') },
        ] },
        { kind: 'select', key: 'codeTheme', label: t('prefs.codeTheme'), initial: current.codeTheme, options: [
          { value: 'default', label: t('prefs.theme.default') }, { value: 'solarized-light', label: 'Solarized Light' },
          { value: 'solarized-dark', label: 'Solarized Dark' }, { value: 'dracula', label: 'Dracula' },
        ] },
        {
          kind: 'radio',
          key: 'sidebar',
          label: t('prefs.sidebar'),
          initial: current.sidebar,
          options: [
            { value: 'classes', label: t('prefs.sidebar.classes') },
            { value: 'files', label: t('prefs.sidebar.files') },
            { value: 'blocks', label: t('prefs.sidebar.blocks') },
          ],
        },
        { kind: 'checkbox', key: 'git', label: t('git.enable'), initial: current.git === true },
      ],
    })
    if (values) {
      savePreferences({ sidebar: values.sidebar as Preferences['sidebar'], appearance: values.appearance as Preferences['appearance'], codeTheme: values.codeTheme as Preferences['codeTheme'], ...(preferences.splitImport === false ? { splitImport: false } : {}), ...(values.git ? { git: true } : {}) })
      setLang(values.lang as Lang)
    }
  }

  const renderHeader = (accountExtra: MenuItem[]) => (
    <header class="topbar">
      <h1 class="brand">{t('app.title')}</h1>
      {name && <Menu label={`${t('project.menu')}: ${name} ▾`} items={projectItems} />}
      {preferences.git && workspace && !viewer && !collab && !backendConnection && <Menu label="Git ▾" items={[
        { label: t('git.title'), onSelect: guarded(async () => { await flush.current?.(); setGitDialog('project') }) },
        { label: t('git.clone'), onSelect: guarded(async () => { await flush.current?.(); setGitDialog('clone') }) },
      ]} />}
      <span class="spacer" />
      {name && collabAvailable && !viewer && !backendConnection && (
        <button
          type="button"
          class={collab ? `collab-button on ${collabInfo?.status ?? ''}` : 'collab-button'}
          title={collab && collabInfo ? t('collab.chip.title', { n: collabInfo.people.length }) : t('collab.button.title')}
          onClick={() => setCollabOpen(true)}
        >
          {collab && collabInfo ? `${collabInfo.readOnly ? '👁' : '👥'} ${collabInfo.status === 'connected' ? collabInfo.people.length : '⚠'}` : t('collab.button')}
        </button>
      )}
      {name && (
        <div class="account-menu">
          <Menu
            align="right"
            title={t('account.title')}
            label={<>
              <span aria-hidden="true">{saveNote === 'saved' ? '✓' : saveNote === 'failed' ? '⚠' : '👤'}</span>
              <span class="btn-text">{saveNote === 'saved' ? t('status.saved') : saveNote === 'saving' ? t('status.saving') : saveNote === 'failed' ? t('account.saveFailed') : t('account.button')}</span>
            </>}
            items={[
              { label: backendConnection ? backendConnection.project.title : t(temporary ? 'status.temporary' : 'account.local'), heading: true, onSelect: () => {} },
              { label: backendConnection ? statusLabels(getLang())[backendConnection.status] : t(viewer ? 'status.readOnly' : temporary ? 'project.memoryWarning' : 'account.autosave'), disabled: true, onSelect: () => {} },
              { label: t('account.saveNow'), disabled: temporary || workspace?.readOnly === true, onSelect: () => void saveNow() },
              { label: t('backup.button'), title: t('backup.title'), divider: true, onSelect: guarded(backup) },
              ...accountExtra,
              ...(backend && !backendConnection ? [{ label: t('project.openWithCode'), divider: true, onSelect: () => setBackendDialog('claim') }] : []),
            ]}
          />
        </div>
      )}
      <button type="button" class="settings-button" title={t('prefs.button')} aria-label={t('prefs.button')} onClick={() => void openPreferences()}>
        <span aria-hidden="true">⚙</span> {t('prefs.button')}
      </button>
    </header>
  )

  return (
    <div
      class="shell"
      // accept file drops everywhere, so that a folder dropped on the top bar is imported rather than opened by the browser
      onDragOver={(e) => dragHasFiles(e.dataTransfer) && e.preventDefault()}
      onDropCapture={(e) => {
        // a dropped folder becomes a new project (each one of several folders, too); plain files fall through to the open project
        const folders = droppedFolders(e.dataTransfer)
        if (folders) {
          e.preventDefault()
          e.stopPropagation()
          closeOverlay()
          guarded(async () => showMade(await importProjectFolders(store, folders, { split: splitOnImport })))()
          return
        }
        // a dropped ZIP is a project, not a file to put into the open one
        const files = Array.from(e.dataTransfer?.files ?? [])
        if (files.length > 0 && files.every((f) => /\.zip$/i.test(f.name))) {
          e.preventDefault()
          e.stopPropagation()
          closeOverlay()
          guarded(async () => showMade(await importProjectDropped(store, files, { split: splitOnImport })))()
        }
      }}
    >
      {backend ? <BackendPanel renderHeader={renderHeader} idleMinutes={config.autoSignOutMinutes} dialog={backendDialog} onDialogChange={(next) => {
        if (!next) codeStarter.current = null // closed without a code: the project is the visitor's from now on
        setBackendDialog(next)
      }} onClaimed={starterClaimed} manager={backend} connection={backendConnection} flush={() => flush.current?.() ?? Promise.resolve()} onOpen={show} onLogout={async () => {
        flush.current = null
        setBackendConnection(null)
        const rest = await store.list()
        if (rest[0]) await show(rest[0])
        else {
          const starter = t('project.untitled')
          await createStarterProject(store, starter, 'project', await newestVersion())
          await show(starter)
        }
      }} /> : renderHeader([])}
      {(() => {
        // Several notices can be true at once (backup, update, collaboration). Stack only the two
        // most important ones, or a narrow screen loses the editor between them.
        const notices: ComponentChildren[] = []
        if (viewer && name) notices.push(
          <div class="notice error" role="alert" key="viewer">
            <span>{t('project.tabViewer')}</span>
            <button type="button" onClick={guarded(() => show(name, false))}>{t('project.tabTake')}</button>
          </div>,
        )
        else if (otherTab && !otherTabDismissed && name) notices.push(
          <div class="notice error" role="alert" key="otherTab">
            <span>{t(lease.current ? 'project.tabOwner' : 'project.otherTab')}</span>
            {lease.current && <button type="button" onClick={guarded(() => show(name, false, true))}>{t('project.tabRelease')}</button>}
            <button type="button" onClick={() => setOtherTabDismissed(true)}>{t('collab.dismiss')}</button>
          </div>,
        )
        if (collabAlert) notices.push(
          <div class="notice error" role="alert" key="collabAlert">
            <span>{collabAlert}</span>
            <button type="button" onClick={() => setCollabAlert(null)}>{t('collab.dismiss')}</button>
          </div>,
        )
        if (update) notices.push(
          <div class="notice" role="status" aria-label={t('pwa.reload')} key="update">
            <span>{t(update.kind === 'waiting' ? 'pwa.update' : 'pwa.stale')}</span>
            <button type="button" class="primary" onClick={() => void update.applyUpdate(() => flush.current?.() ?? Promise.resolve()).catch(reportReloadFailure)}>{t('pwa.reload')}</button>
            <button type="button" onClick={() => setUpdate(null)}>{t('version.later')}</button>
          </div>,
        )
        if (backupNote) notices.push(
          <div class="notice" role="status" key="backup">
            <span>{t(backupNote === 'full' ? 'backup.full' : 'backup.hint')}</span>
            <button type="button" class="primary" onClick={guarded(backup)}>{t('backup.hint.now')}</button>
            <button type="button" onClick={() => (saveBackupRecord(Date.now()), setBackupNote(null))}>{t('backup.hint.later')}</button>
          </div>,
        )
        if (collabNote) notices.push(<div class="notice" role="status" key="reconnecting"><span>{t('collab.reconnecting')}</span></div>)
        if (collab && collabInfo && collabInfo.status === 'offline') notices.push(<div class="notice" role="status" key="offline"><span>{t('collab.offlineBanner')}</span></div>)
        return notices.slice(0, 2)
      })()}
      {collab && collabInfo && collabInfo.following !== null && (
        <div class="collab-follow-bar" role="status">
          <span>{t('collab.following', { name: collabInfo.people.find((p) => p.id === collabInfo.following)?.name ?? '' })}</span>
          <button type="button" onClick={() => collab.follow(null)}>
            {t('collab.following.stop')}
          </button>
        </div>
      )}
      {collab && collabInfo && !collabInfo.readOnly && collabInfo.locked && (
        <div class="collab-follow-bar" role="status">
          <span>{t('collab.pair.locked', { name: collabInfo.people.find((p) => p.id === collabInfo.driver)?.name ?? '' })}</span>
          <button type="button" onClick={() => collab.takeWheel()}>
            ✏️ {t('collab.pair.take')}
          </button>
        </div>
      )}
      {workspace && name && <ProjectView pythonSettingsOpen={pythonSettingsOpen} onClosePythonSettings={() => setPythonSettingsOpen(false)} key={`${name}:${revision}:${viewer}${collab ? `#${collab.invite.room}` : ''}`} collab={collab} workspace={workspace} projectName={name} runner={runner} catalog={catalog} language={language} registerFlush={(f, pending) => {
        flush.current = f
        pendingTexts.current = pending
      }} serverStatus={backendConnection ? statusLabels(getLang())[backendConnection.status] : undefined} onBackup={(pending) => emergencyBackup(current, pending)} />}
      <input
        ref={zipInput}
        type="file"
        accept=".zip,application/zip"
        hidden
        onChange={(e) => {
          const file = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (file) {
            closeOverlay()
            guarded(async () => showMade(await importProjectZip(store, file, { split: splitOnImport })))()
          }
        }}
      />
      {collabOpen && (
        <CollabDialog
          collab={collab}
          initialName={savedName()}
          onStart={async (person) => {
            await startCollab(person)
          }}
          onStop={stopCollab}
          onJoin={joinByCode}
          onCode={makeCode}
          onRename={(person) => {
            rememberName(cleanName(person))
            collabRef.current?.setName(person)
          }}
          onClose={() => setCollabOpen(false)}
        />
      )}
      {sharing && <ShareDialog context={sharing} onClose={() => setSharing(null)} />}
      <input
        ref={filesInput}
        type="file"
        multiple
        accept=".py,.png,.jpg,.jpeg,.gif,.webp,.svg,.wav,.mp3,.ogg,.txt,.json,.csv"
        hidden
        onChange={(e) => {
          const list = Array.from(e.currentTarget.files ?? [])
          e.currentTarget.value = ''
          if (list.length > 0) {
            closeOverlay()
            guarded(async () => showMade(await importProjectFiles(store, list, { split: splitOnImport })))()
          }
        }}
      />
      {overlay === 'welcome' && (
        <Welcome
          actions={importActions}
          onStart={() => {
            firstProject.current = null // the visitor keeps it, so nothing may replace it later
            closeOverlay()
          }}
          onTemplate={(id) => void guarded(async () => showMade(await createTemplateProject(store, id, await newestVersion())))()}
          onCode={backend ? () => {
            codeStarter.current = firstProject.current
            firstProject.current = null // the code dialog may be cancelled: then the visitor works in this project
            closeOverlay()
            setBackendDialog('claim')
          } : undefined}
        />
      )}
      {overlay === 'import' && <ImportGuide actions={importActions} onClose={closeOverlay} />}
      <input
        ref={folderInput}
        type="file"
        // @ts-expect-error non-standard but supported by every current browser
        webkitdirectory={true}
        multiple
        hidden
        onChange={(e) => {
          const list = e.currentTarget.files
          const source = list && list.length > 0 ? fromFileList(list) : null
          e.currentTarget.value = ''
          if (source) {
            closeOverlay()
            guarded(async () => showMade(await importProjectFolder(store, source, { split: splitOnImport })))()
          }
        }}
      />
      <LoadingBanner runner={runner} language={language} onReload={() => void reloadAfterSave()} />
      <DialogHost />
      {gitDialog && workspace && <GitDialog workspace={workspace} clone={gitDialog === 'clone'} onClone={cloneRepository} onPulled={() => { flush.current = null; setRevision(v => v + 1) }} onClose={() => setGitDialog(null)} />}
      <ContextMenuHost />
    </div>
  )
}
