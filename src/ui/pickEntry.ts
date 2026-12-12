import { t, type MessageKey } from '../i18n'
import { ENTRY_DEFAULT } from '../project/manifest'
import { rankStartFiles, type StartCandidate, type StartReason } from '../project/startFile'
import type { Fs } from '../workspace'
import { openDialog } from './dialogs'

/** Files bigger than this are not read to guess the start file: they cannot be a program a pupil wants to start. */
const MAX_READ = 512 * 1024
const MAX_FILES = 40

const REASON: Record<StartReason, MessageKey> = {
  runs: 'run.entry.reason.runs',
  'main-guard': 'run.entry.reason.mainGuard',
  name: 'run.entry.reason.name',
  miniworlds: 'run.entry.reason.miniworlds',
}

/** The texts of the Python files, as far as they are cheap to read (an unreadable file just carries no evidence). */
async function candidates(fs: Fs, python: readonly string[]): Promise<StartCandidate[]> {
  const out: StartCandidate[] = []
  for (const path of python.slice(0, MAX_FILES)) {
    try {
      if ((await fs.readBytes(path)).length > MAX_READ) out.push({ path, text: '' })
      else out.push({ path, text: await fs.read(path) })
    } catch {
      out.push({ path, text: '' })
    }
  }
  for (const path of python.slice(MAX_FILES)) out.push({ path, text: '' })
  return out
}

/** The file Start will run when it can decide without asking. */
export function automaticStartFile(paths: readonly string[], configured: string): string | null {
  if (paths.includes(configured)) return configured
  if (paths.includes(ENTRY_DEFAULT)) return ENTRY_DEFAULT
  const python = paths.filter((path) => path.endsWith('.py'))
  return python.length === 1 ? (python[0] ?? null) : null
}

/** Ask which Python file starts an ambiguous project, with the most likely answer first. */
export async function pickEntry(fs: Fs, paths: readonly string[], configured: string, submit: 'run.run' | 'dialog.ok'): Promise<string | null> {
  const automatic = automaticStartFile(paths, configured)
  if (automatic) return automatic
  const python = paths.filter((path) => path.endsWith('.py')).sort()
  if (python.length === 0) return null
  const ranked = rankStartFiles(await candidates(fs, python))
  const values = await openDialog({
    title: t('run.entry.title'),
    message: t('run.entry.message'),
    fields: [{
      kind: 'radio',
      key: 'entry',
      label: t('run.entry.label'),
      initial: ranked[0]?.path ?? (python[0] as string),
      options: ranked.map((file) => ({ value: file.path, label: file.path, ...(file.reason ? { hint: t(REASON[file.reason]) } : {}) })),
    }],
    submit,
  })
  return typeof values?.entry === 'string' && python.includes(values.entry) ? values.entry : null
}
