import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import { t } from '../i18n'
import type { Catalog } from '../packages/catalog'
import { ENTRY_DEFAULT } from '../project/manifest'
import { isTextPath } from '../project/search'
import { isProgramText } from '../history/restore'
import { cleanRequirements, type ProjectSettings } from '../project/settings'
import { readRequirements } from '../project/requirements'
import { prefetchAllowed } from '../runtime/prefetch'
import type { RunResult, Runner, RuntimeConfig } from '../runtime/runner'
import { errorNote, type ErrorNote } from '../runtime/explain'
import { errorLocation, type TraceLocation } from '../runtime/traceback'
import type { Fs } from '../workspace'
import { infoDialog } from './dialogs'
import { pickEntry } from './pickEntry'
import type { EditorHost } from './editorHost'
import { useRunnerState } from './hooks'
import type { Session } from './session'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
/** Wait for the version list, but not for long: offline start must stay quick. */
const catalogReady = (catalog: Catalog) => Promise.race([catalog.load(), sleep(2500)])

/** How a started program ended; `notstarted` means nothing ran (no start file, unsaved edits, no runtime). */
export type RunStatus = 'ok' | 'error' | 'stopped' | 'notstarted'

export interface RunOutcome {
  status: RunStatus
  /** The traceback, or why the program did not start. */
  error?: string
}

/** Run and stop from outside the editor (the embedding page); `run` answers with what happened. */
export interface ProgramApi {
  run: () => Promise<RunOutcome>
  stop: () => Promise<void>
}

/** Packages come from the project settings and from the project's requirements.txt (read anew each time). */
export async function runtimeConfig(settings: ProjectSettings, catalog: Catalog, fs: Fs): Promise<RuntimeConfig> {
  // Unpinned projects get the newest known version as an exact number, so a worker is reused instead of re-resolving "latest".
  return { miniworlds: settings.miniworlds ?? catalog.data?.latest ?? null, packages: cleanRequirements([...settings.packages, ...(await readRequirements(fs))]) }
}

interface Args {
  runner: Runner
  catalog: Catalog
  fs: Fs
  session: Session | null
  host: { current: EditorHost | null }
  settings: ProjectSettings
  settingsLoaded: boolean
  /** `miniworlds` starts the world paused under the ScenarioHost; `program` runs it like a normal program. */
  mode: 'program' | 'miniworlds'
  refresh: () => Promise<void>
  /** Persist a newly chosen start file (no main.py): project.toml, or browser storage for single-file projects. */
  setEntry?: (entry: string) => Promise<void>
  /** Reads the project's stored settings now (the run uses these, so it never starts with stale or default values). */
  freshSettings?: () => Promise<ProjectSettings>
  /** The program ended without an error: remember this state as one that worked. */
  onWorked?: (texts: Record<string, string>) => void
  /** After an error: put the project back to the last state that worked (null when there is none or nothing differs). */
  restorePoint?: () => Promise<(() => void) | null>
}

/** Run/stop a project, show where it failed, write back files the program created. */
export function useProgram({ runner, catalog, fs, session, host, settings, settingsLoaded, mode, refresh, setEntry, freshSettings, onWorked, restorePoint }: Args) {
  const state = useRunnerState(runner)
  const [launching, setLaunching] = useState(false)
  const pendingLaunch = useRef<AbortController | null>(null)
  const config = useRef<RuntimeConfig>({ miniworlds: null, packages: [] })
  const configKey = JSON.stringify([settings.miniworlds, settings.packages])

  // Warm up Python as soon as the project is open, so that "Run" starts quickly.
  // On metered/slow connections the runtime boots on the first Run instead, so
  // the editor itself loads without the ~10 MB download.
  useEffect(() => {
    if (!settingsLoaded || !prefetchAllowed()) return
    let stale = false
    void catalogReady(catalog).then(async () => {
      const next = await runtimeConfig(settings, catalog, fs)
      if (stale || runner.state.phase === 'running' || runner.state.phase === 'stopping') return
      config.current = next
      runner.ensureBooted(config.current).catch(() => {}) // the failure is already in the console
    })
    return () => {
      stale = true
    }
    // bewusst schmal: diese Eingaben ändern das Ergebnis, alles andere ist stabil oder kommt über eine Ref
  }, [runner, catalog, settingsLoaded, configKey])

  const jumpTo = useCallback(
    async ({ path, line, offset }: TraceLocation, note: ErrorNote | null = null) => {
      if (!session || !(await fs.exists(path))) return
      // the cursor goes where Python's markers point; the offset counts from the end of the line's indentation
      let column = 0
      if (offset !== undefined && isTextPath(path)) {
        const source = new TextDecoder().decode(await fs.readBytes(path)).split('\n')[line - 1] ?? ''
        column = (/^\s*/.exec(source) as RegExpExecArray)[0].length + offset
      }
      await session.open(path, { line, column, length: 0 })
      if (isTextPath(path)) host.current?.markError(line, note)
    },
    [fs, session, host],
  )

  const applyChanges = useCallback(
    async (result: RunResult) => {
      if (!session) return
      for (const path of result.deleted) {
        await fs.remove(path).catch(() => {})
        await session.removed(path)
      }
      for (const [path, buffer] of Object.entries(result.changed)) {
        const bytes = new Uint8Array(buffer)
        if (isTextPath(path)) await session.writeText(path, new TextDecoder().decode(bytes))
        else await fs.write(path, bytes)
      }
      if (result.deleted.length > 0 || Object.keys(result.changed).length > 0) await refresh()
    },
    [fs, session, refresh],
  )

  const run = useCallback(async (runMode = mode, beforeRun?: () => Promise<unknown>): Promise<RunOutcome> => {
    if (!session || pendingLaunch.current) return { status: 'notstarted' }
    const launch = new AbortController()
    pendingLaunch.current = launch
    setLaunching(true)
    try {
      await beforeRun?.()
      launch.signal.throwIfAborted()
      try {
        await session.saveAll()
      } catch {
        launch.signal.throwIfAborted()
        // explain, but do not wait for the click: an embedding page needs the outcome now, not after a dialog
        void infoDialog(t('dialog.error'), t('save.failedRun'))
        return { status: 'notstarted', error: t('save.failedRun') }
      }
      host.current?.clearErrors()
      // the stored settings decide what runs; read them now, never start with stale or default values
      const fresh = await (freshSettings ? freshSettings() : Promise.resolve(settings))
      const entries = (await fs.list()).filter((e) => e.kind === 'file')
      launch.signal.throwIfAborted()
      const paths = entries.map((file) => file.path)
      const entry = await pickEntry(fs, paths, fresh.entry, 'run.run')
      launch.signal.throwIfAborted()
      if (!entry) {
        if (!paths.some((path) => path.endsWith('.py'))) {
          void infoDialog(t('dialog.error'), t('run.noEntry', { entry: ENTRY_DEFAULT }))
          return { status: 'notstarted', error: t('run.noEntry', { entry: ENTRY_DEFAULT }) }
        }
        return { status: 'notstarted' }
      }
      if (entry !== fresh.entry) await setEntry?.(entry)
      const files: Record<string, Uint8Array> = {}
      for (const e of entries) {
        launch.signal.throwIfAborted()
        files[e.path] = await fs.readBytes(e.path)
      }
      // what is about to run (not what is in the editor when it ends: that may have been edited meanwhile)
      const sent = Object.fromEntries(Object.entries(files).filter(([path]) => isProgramText(path)).map(([path, bytes]) => [path, new TextDecoder().decode(bytes)]))
      await catalogReady(catalog)
      const nextConfig = await runtimeConfig(fresh, catalog, fs)
      launch.signal.throwIfAborted()
      config.current = nextConfig
      const running = runner.run(files, entry, nextConfig, { scenario: runMode === 'miniworlds', signal: launch.signal })
      runner.canvas.focus()
      const result = await running
      await applyChanges(result)
      if (result.error) {
        const location = errorLocation(result.error)
        const note = errorNote(result.error)
        const restore = await restorePoint?.()
        const full = note && restore ? { ...note, restore } : note
        if (location) await jumpTo(location, full)
        // a traceback without a /project/ frame has no line to jump to: the card still appears, at the top of the shown file
        else if (full) host.current?.markNote(full)
        return { status: 'error', error: result.error }
      }
      // a stopped run had no error: the state ran until the stop, so it counts as one that worked
      onWorked?.(sent)
      return result.stopped ? { status: 'stopped' } : { status: 'ok' }
    } catch (error) {
      if (launch.signal.aborted || (error instanceof Error && error.message === t('run.cancelled'))) return { status: 'stopped' }
      const reason = t('run.offline', { version: config.current.miniworlds ?? 'latest' })
      void infoDialog(t('dialog.error'), reason)
      return { status: 'notstarted', error: reason }
    } finally {
      if (pendingLaunch.current === launch) {
        pendingLaunch.current = null
        setLaunching(false)
      }
    }
  }, [session, fs, catalog, settings, freshSettings, runner, host, mode, applyChanges, jumpTo, setEntry, onWorked, restorePoint])

  const stop = useCallback(async () => {
    if (pendingLaunch.current) {
      pendingLaunch.current.abort()
      pendingLaunch.current = null
      setLaunching(false)
    }
    const changes = await runner.stop()
    await applyChanges({ ...changes, error: null, stopped: true })
  }, [runner, applyChanges])

  // "launching" only covers the time until the program is actually running; a running program can be restarted.
  useEffect(() => {
    if (state.phase === 'running') {
      pendingLaunch.current = null
      setLaunching(false)
    }
  }, [state.phase])

  const busy = launching || state.phase === 'running' || state.phase === 'stopping'
  return { run, stop, jumpTo, busy, launching, state }
}
