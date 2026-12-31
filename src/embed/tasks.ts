import type { Fs } from '../workspace'
import { LEGACY_META_FILE, META_FILE, loadMeta } from '../miniworlds/meta'
import type { TaskProgress } from './protocol'

/** Whether a changed path can affect the task progress (the project's task file). */
export const isTaskMetaPath = (path: string): boolean => path === META_FILE || path === LEGACY_META_FILE

/**
 * Reads the current task list and completion state from the project's own metadata (`miniworlds.json`, or the legacy
 * `greenfoot.json`). The result is plain data so embedding pages can display progress or store it with a submission.
 */
export async function collectTaskProgress(fs: Fs): Promise<TaskProgress[]> {
  const meta = await loadMeta(fs)
  return meta.tasks.map((text, index) => ({
    index,
    text,
    done: meta.tasksDone[String(index)] === true,
    hasCheck: Boolean(meta.checks?.[index]),
  }))
}
