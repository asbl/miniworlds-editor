import { useCallback, useEffect, useState } from 'preact/hooks'
import { MANIFEST_FILE, type ProjectKind } from '../project/manifest'
import { DEFAULT_SETTINGS, browserKeyValue, loadSettings, saveSettings, type ProjectSettings } from '../project/settings'
import type { Fs } from '../workspace'
import type { Session } from './session'

const keyValue = browserKeyValue()

/** Per-project runtime settings (pinned engine version, packages, start file): in project.toml, or browser storage for single-file projects. */
export function useSettings(fs: Fs, kind: ProjectKind, projectName: string, session: Session | null) {
  const [settings, setSettings] = useState<ProjectSettings>(DEFAULT_SETTINGS)
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    if (kind === 'empty') return
    let stale = false
    void loadSettings(fs, kind, projectName, keyValue).then((s) => {
      if (stale) return
      setSettings(s)
      setLoaded(true)
    })
    return () => {
      stale = true
    }
  }, [fs, kind, projectName])

  /** Reads what is really stored right now (for updates and runs: never merge into, or run with, stale state). */
  const load = useCallback(
    () => (kind === 'empty' ? Promise.resolve<ProjectSettings>({ ...DEFAULT_SETTINGS }) : loadSettings(fs, kind, projectName, keyValue)),
    [fs, kind, projectName],
  )

  const update = useCallback(
    async (patch: Partial<ProjectSettings>) => {
      // Merge into what is really stored, not into possibly stale state: an update right after the project opened
      // must not overwrite a freshly chosen start file (or the pinned version) with defaults.
      const next = { ...(await load()), ...patch }
      setSettings(next)
      await session?.saveAll() // project.toml may be open with unsaved edits
      await saveSettings(fs, kind, projectName, keyValue, next)
      if (kind === 'project') await session?.reload(MANIFEST_FILE)
    },
    [fs, kind, projectName, session, load],
  )

  return { settings, loaded, load, update }
}
