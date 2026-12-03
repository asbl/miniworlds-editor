import type { FileEntry } from '../workspace'
import { ENTRY_DEFAULT } from './manifest'

/**
 * Which Python file starts a program that was not made in this editor. Imported projects often have no `main.py`, and
 * choosing from a plain alphabetical list asks a pupil to guess. The evidence below is cheap to read and is named in the
 * dialog, so that a wrong guess is easy to overrule.
 */

export interface StartCandidate {
  path: string
  /** The file's text; '' when it could not be read. */
  text: string
}

/** The strongest evidence for one file; the dialog shows it next to the choice. */
export type StartReason = 'runs' | 'main-guard' | 'name' | 'miniworlds'

export interface RankedStart {
  path: string
  /** null: nothing in the file points at it being the start; then only its size speaks for it. */
  reason: StartReason | null
  size: number
}

/** `welt.run()` — a world is started here (also `spiel.run(...)`, `self.run()` in an old program). */
const STARTS_A_WORLD = /(?:^|[^\w.])[\w.]+\s*\.\s*run\s*\(/m
/** `if __name__ == "__main__":` — the file is meant to be started directly. */
const MAIN_GUARD = /^if\s+__name__\s*==\s*['"]__main__['"]\s*:/m
const IMPORTS_ENGINE = /^\s*(?:import\s+miniworlds|from\s+miniworlds)/m
/** Names that pupils and IDEs give the file one clicks. */
const START_NAME = /^(main|start|spiel|game|run|app|programm|program)$/i

const WEIGHT: Record<StartReason, number> = { runs: 8, 'main-guard': 4, name: 3, miniworlds: 2 }

const weight = (reason: StartReason | null) => (reason === null ? 0 : WEIGHT[reason])

function evidence(candidate: StartCandidate): StartReason | null {
  const { text } = candidate
  if (STARTS_A_WORLD.test(text)) return 'runs'
  if (MAIN_GUARD.test(text)) return 'main-guard'
  const name = candidate.path.split('/').pop() ?? candidate.path
  if (START_NAME.test(name.replace(/\.[^.]*$/, ''))) return 'name'
  if (IMPORTS_ENGINE.test(text)) return 'miniworlds'
  return null
}

/**
 * All candidates, the most likely start first: evidence first, then the bigger program, then the name. The order is
 * stable, so a project with no evidence at all is still listed alphabetically.
 */
export function rankStartFiles(candidates: readonly StartCandidate[]): RankedStart[] {
  return candidates
    .map((candidate) => {
      const reason = evidence(candidate)
      return { path: candidate.path, reason, size: candidate.text.length }
    })
    .sort((a, b) => {
      const difference = weight(b.reason) - weight(a.reason)
      if (difference !== 0) return difference
      if (a.size !== b.size) return b.size - a.size
      return a.path.localeCompare(b.path)
    })
}

/**
 * The file to show when a project opens: the chosen start file (the pupil picked it once, so it is the one they want),
 * then `main.py`, then the first file the tree lists.
 */
export function startFileToOpen(entries: readonly FileEntry[], entry: string): string | null {
  const files = entries.filter((e) => e.kind === 'file')
  return (
    files.find((e) => e.path === entry)?.path ??
    files.find((e) => e.path === ENTRY_DEFAULT)?.path ??
    files[0]?.path ??
    null
  )
}
