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
import { infoDialog, openDialog } from './dialogs'
import type { EditorHost } from './editorHost'
import { useRunnerState } from './hooks'
import type { Session } from './session'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
/** Wait for the version list, but not for long: offline start must stay quick. */
const catalogReady = (catalog: Catalog) => Promise.race([catalog.load(), sleep(2500)])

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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runner, catalog, settingsLoaded, configKey])

  const jumpTo = useCallback(
    async ({ path, line }: TraceLocation, note: ErrorNote | null = null) => {
      if (!session || !(await fs.exists(path))) return
      await session.open(path, { line, column: 0, length: 0 })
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

  /** The file "Run" executes: the configured entry, main.py when the entry is gone, or the user's choice when there is no main.py. */
  const resolveEntry = useCallback(
    async (entries: readonly { path: string }[], configured: string): Promise<string | null> => {
      if (entries.some((e) => e.path === configured)) return configured
      if (entries.some((e) => e.path === ENTRY_DEFAULT)) {
        if (configured !== ENTRY_DEFAULT) await setEntry?.(ENTRY_DEFAULT) // the chosen file came back as main.py: remember that
        return ENTRY_DEFAULT
      }
      const python = entries
        .filter((e) => e.path.endsWith('.py'))
        .map((e) => e.path)
        .sort()
      if (python.length === 0) {
        await infoDialog(t('dialog.error'), t('run.noEntry', { entry: ENTRY_DEFAULT }))
        return null
      }
      // A single Python file leaves nothing to choose; more than one: ask which one starts the program.
      if (python.length === 1) {
        await setEntry?.(python[0] as string)
        return python[0] as string
      }
      const values = await openDialog({
        title: t('run.entry.title'),
        message: t('run.entry.message'),
        fields: [
          {
            kind: 'radio',
            key: 'entry',
            label: t('run.entry.label'),
            initial: python[0] as string,
            options: python.map((path) => ({ value: path, label: path })),
          },
        ],
        submit: 'run.run',
      })
      const chosen = typeof values?.entry === 'string' && values.entry !== '' ? values.entry : null
      if (!chosen) return null // cancelled: nothing runs
      await setEntry?.(chosen)
      return chosen
    },
    [setEntry],
  )

  const run = useCallback(async () => {
    if (!session || launching) return
    setLaunching(true)
    try {
      await session.saveAll()
      host.current?.clearErrors()
      // the stored settings decide what runs; read them now, never start with stale or default values
      const fresh = await (freshSettings ? freshSettings() : Promise.resolve(settings))
      const entries = (await fs.list()).filter((e) => e.kind === 'file')
      const entry = await resolveEntry(entries, fresh.entry)
      if (!entry) return
      const files: Record<string, Uint8Array> = {}
      for (const e of entries) files[e.path] = await fs.readBytes(e.path)
      // what is about to run (not what is in the editor when it ends: that may have been edited meanwhile)
      const sent = Object.fromEntries(Object.entries(files).filter(([path]) => isProgramText(path)).map(([path, bytes]) => [path, new TextDecoder().decode(bytes)]))
      await catalogReady(catalog)
      config.current = await runtimeConfig(fresh, catalog, fs)
      const running = runner.run(files, entry, config.current, { scenario: mode === 'miniworlds' })
      runner.canvas.focus()
      const result = await running
      await applyChanges(result)
      if (result.error) {
        const location = errorLocation(result.error)
        const note = errorNote(result.error)
        const restore = await restorePoint?.()
        if (location) await jumpTo(location, note && restore ? { ...note, restore } : note)
      } else {
        onWorked?.(sent)
      }
    } catch (error) {
      if (!(error instanceof Error && error.message === t('run.cancelled'))) {
        await infoDialog(t('dialog.error'), t('run.offline', { version: config.current.miniworlds ?? 'latest' }))
      }
    } finally {
      setLaunching(false)
    }
  }, [session, launching, fs, catalog, settings, freshSettings, runner, host, mode, applyChanges, jumpTo, resolveEntry, onWorked, restorePoint])

  const stop = useCallback(async () => {
    const changes = await runner.stop()
    await applyChanges({ ...changes, error: null, stopped: true })
  }, [runner, applyChanges])

  // "launching" only covers the time until the program is actually running; a running program can be restarted.
  useEffect(() => {
    if (state.phase === 'running') setLaunching(false)
  }, [state.phase])

  const busy = launching || state.phase === 'running' || state.phase === 'stopping'
  return { run, stop, jumpTo, busy, state }
}
