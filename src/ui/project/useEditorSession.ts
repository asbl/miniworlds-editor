import { useEffect, useRef, useState } from 'preact/hooks'
import type { Lang } from '../../i18n'
import { detectKind } from '../../project/manifest'
import { browserKeyValue, loadSettings } from '../../project/settings'
import { startFileToOpen } from '../../project/startFile'
import type { Fs } from '../../workspace'
import { EditorHost } from '../editorHost'
import { Session } from '../session'
import { isSyncedFs } from '../../collab/shared'
import type { Collab } from '../../collab/collab'
import { reportError } from './reportError'

interface Args {
  fs: Fs
  projectName: string
  collab?: Collab | null
  lang: Lang
  /** The parent calls the registered function to flush unsaved edits before export, switching projects, etc. */
  registerFlush: (flush: (() => Promise<void>) | null, pending?: () => Record<string, string>) => void
  /** Also flush what belongs to the project but not to a file (miniworlds.json). */
  flushMeta: { current: () => Promise<void> }
  refresh: () => Promise<void>
  onCursor: (position: { path: string; line: number }) => void
  onProblems: (count: number) => void
}

/** The code editor and the session (open files, saving) of one project: created when the project opens, destroyed when it closes. */
export function useEditorSession({ fs, projectName, collab, lang, registerFlush, flushMeta, refresh, onCursor, onProblems }: Args) {
  const mount = useRef<HTMLDivElement>(null)
  const host = useRef<EditorHost | null>(null)
  const [session, setSession] = useState<Session | null>(null)

  useEffect(() => {
    let sess: Session | null = null
    const editor = new EditorHost(mount.current as HTMLElement, (path, text) => sess?.edit(path, text), lang, (path, line) => onCursor({ path, line }))
    host.current = editor
    if (collab) {
      editor.setCollab(collab.editorSource())
      editor.setLocked(collab.locked)
    }
    editor.onProblems = onProblems
    sess = new Session(fs, editor, undefined, isSyncedFs(fs) ? fs.mirror : fs)
    setSession(sess)
    registerFlush(async () => {
      await (sess as Session).saveAll()
      await flushMeta.current()
    }, () => (sess as Session).pendingTexts())
    void (async () => {
      try {
        await refresh()
        const list = await fs.list()
        // an imported project has no main.py: show the file that was chosen to start it, not the first one in the tree
        const settings = await loadSettings(fs, detectKind(list), projectName, browserKeyValue())
        const first = startFileToOpen(list, settings.entry)
        if (first) await sess.open(first)
      } catch (error) {
        // a project that cannot even be listed must not leave an empty-looking editor without a word
        await reportError(error)
      }
    })()
    const flush = () => void sess?.saveAll().catch(() => {})
    // Browsers do not wait for asynchronous storage during `pagehide`; hiding the tab is the reliable earlier signal.
    const hidden = () => {
      if (document.visibilityState === 'hidden') flush()
    }
    // Only normal closing needs this: a failed save would otherwise silently lose the edits still in memory.
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!sess || (sess.state.dirty.size === 0 && sess.state.failed.size === 0)) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('beforeunload', beforeUnload)
    return () => {
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('beforeunload', beforeUnload)
      registerFlush(null)
      void sess
        ?.saveAll()
        .catch(() => {})
        .finally(() => sess?.dispose())
      editor.destroy()
      host.current = null
    }
    // one editor per project: only a different file system starts over
    // bewusst schmal: diese Eingaben ändern das Ergebnis, alles andere ist stabil oder kommt über eine Ref
  }, [fs])

  useEffect(() => host.current?.setLang(lang), [lang])

  return { mount, host, session }
}
