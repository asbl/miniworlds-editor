import type { FileEntry } from '../workspace'
import { parseToml, stringifyToml, updateToml } from './toml'

export const MANIFEST_FILE = 'project.toml'
export const ENTRY_DEFAULT = 'main.py'

/** `project` = project.toml present; `legacy` = a lone main.py (never migrated automatically). */
export type ProjectKind = 'project' | 'legacy' | 'empty' | 'other'

export interface Manifest {
  name: string
  /** Pinned miniworlds version, or null = "latest". */
  miniworlds: string | null
  entry: string
  packages: string[]
}

export function detectKind(entries: readonly FileEntry[]): ProjectKind {
  const files = new Set(entries.filter((e) => e.kind === 'file').map((e) => e.path))
  if (files.has(MANIFEST_FILE)) return 'project'
  if (files.has(ENTRY_DEFAULT)) return 'legacy'
  return files.size === 0 ? 'empty' : 'other'
}

export function parseManifest(text: string, fallbackName = ''): Manifest {
  const { tables, root } = parseToml(text)
  const project = tables.project ?? root
  const str = (v: unknown) => (typeof v === 'string' && v !== '' ? v : null)
  const pkgs = tables.packages?.requires
  return {
    name: str(project.name) ?? fallbackName,
    miniworlds: str(project.miniworlds),
    entry: str(project.entry) ?? ENTRY_DEFAULT,
    packages: Array.isArray(pkgs) ? pkgs : [],
  }
}

/**
 * The same document with only the known keys changed. Comments, the order of the lines and tables this editor does not
 * know survive; a file that does not parse is the caller's business (it is replaced, not updated).
 */
export function updateManifest(text: string, m: Manifest): string {
  const { tables } = parseToml(text)
  const project = tables.project ? 'project' : null // the keys were read from [project] or, without it, from the top
  return updateToml(text, [
    { table: project, key: 'name', value: m.name },
    { table: project, key: 'entry', value: m.entry },
    { table: project, key: 'miniworlds', value: m.miniworlds },
    { table: 'packages', key: 'requires', value: m.packages.length > 0 ? m.packages : null },
  ])
}

export function serializeManifest(m: Manifest): string {
  const project: Record<string, string> = { name: m.name, entry: m.entry }
  if (m.miniworlds) project.miniworlds = m.miniworlds
  const tables: Record<string, Record<string, string[]>> = { project: project as never }
  if (m.packages.length > 0) tables.packages = { requires: m.packages }
  return stringifyToml({ root: {}, tables })
}
