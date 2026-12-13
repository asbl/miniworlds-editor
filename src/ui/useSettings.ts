import { useCallback, useEffect, useRef, useState } from 'preact/hooks'
import { MANIFEST_FILE, type ProjectKind } from '../project/manifest'
import { DEFAULT_SETTINGS, browserKeyValue, loadSettings, saveSettings, type ProjectSettings } from '../project/settings'
import type { FileEntry, Fs } from '../workspace'
import type { Session } from './session'

const keyValue = browserKeyValue()

/** Per-project runtime settings (pinned engine version, packages, start file): in project.toml, or browser storage for single-file projects. */
export function useSettings(fs: Fs, kind: ProjectKind, projectName: string, session: Session | null, entries: readonly FileEntry[], manifestDirty: boolean, readOnly = false) {
  const [settings, setSettings] = useState<ProjectSettings>(DEFAULT_SETTINGS)
  const [loaded, setLoaded] = useState(false)
  const writes = useRef(Promise.resolve())
  const revision = useRef(0)

  useEffect(() => {
    if (kind === 'empty' || manifestDirty) return
    let stale = false
    const reading = revision.current
    void loadSettings(fs, kind, projectName, keyValue).then((s) => {
      if (stale || reading !== revision.current) return
      setSettings(s)
      setLoaded(true)
    })
    return () => {
      stale = true
    }
  }, [fs, kind, projectName, entries, manifestDirty])

  const readStored = useCallback(
    () => (kind === 'empty' ? Promise.resolve<ProjectSettings>({ ...DEFAULT_SETTINGS }) : loadSettings(fs, kind, projectName, keyValue)),
    [fs, kind, projectName],
  )

  /** A run waits for a setting the user just changed, then reads the saved project. */
  const load = useCallback(async () => {
    await writes.current
    return readStored()
  }, [readStored])

  const update = useCallback(
    (patch: Partial<ProjectSettings>) => {
      const saved = writes.current.then(async () => {
        await session?.saveAll() // project.toml may be open with unsaved edits
        const next = { ...(await readStored()), ...patch }
        if (!readOnly) await saveSettings(fs, kind, projectName, keyValue, next)
        revision.current += 1
        setSettings(next)
        setLoaded(true)
        if (kind === 'project') await session?.reload(MANIFEST_FILE).catch((error) => {
          // The settings are already saved; a failed refresh must not roll back the file operation.
          console.warn('Project settings: could not refresh the open manifest', error)
        })
      })
      writes.current = saved.catch(() => {})
      return saved
    },
    [fs, kind, projectName, session, readStored, readOnly],
  )

  return { settings, loaded, load, update }
}
