import type { Fs } from '../workspace'
import { ENTRY_DEFAULT, MANIFEST_FILE, parseManifest, serializeManifest, updateManifest, type ProjectKind } from './manifest'

/** What a project needs from the runtime: pinned engine version (null = newest), extra packages and the start file. */
export interface ProjectSettings {
  miniworlds: string | null
  packages: string[]
  /** The file "Run" executes (project.toml `entry`; chosen once when there is no main.py). */
  entry: string
}

export const DEFAULT_SETTINGS: ProjectSettings = { miniworlds: null, packages: [], entry: ENTRY_DEFAULT }

/** Minimal storage for single-file projects, which have no project.toml (and are never migrated automatically). */
export interface KeyValue {
  get(key: string): string | null
  set(key: string, value: string): void
}

const memory = new Map<string, string>()

export function browserKeyValue(): KeyValue {
  return {
    get(key) {
      try {
        return localStorage.getItem(key) ?? memory.get(key) ?? null
      } catch {
        return memory.get(key) ?? null
      }
    },
    set(key, value) {
      memory.set(key, value)
      try {
        localStorage.setItem(key, value)
      } catch {
        /* the choice then lasts until reload */
      }
    },
  }
}

const legacyKey = (project: string) => `miniworlds-editor.settings.${project}`

export async function loadSettings(fs: Fs, kind: ProjectKind, project: string, store: KeyValue): Promise<ProjectSettings> {
  if (kind === 'project') {
    try {
      const m = parseManifest(await fs.read(MANIFEST_FILE), project)
      return { miniworlds: m.miniworlds, packages: m.packages, entry: m.entry }
    } catch {
      return { ...DEFAULT_SETTINGS } // unreadable project.toml: run with defaults, do not crash the editor
    }
  }
  try {
    const raw = JSON.parse(store.get(legacyKey(project)) ?? '{}') as Partial<ProjectSettings>
    return {
      miniworlds: typeof raw.miniworlds === 'string' ? raw.miniworlds : null,
      packages: Array.isArray(raw.packages) ? raw.packages.filter((p): p is string => typeof p === 'string') : [],
      entry: typeof raw.entry === 'string' && raw.entry !== '' ? raw.entry : ENTRY_DEFAULT,
    }
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export async function saveSettings(fs: Fs, kind: ProjectKind, project: string, store: KeyValue, settings: ProjectSettings): Promise<void> {
  if (kind === 'project') {
    const text = await fs.read(MANIFEST_FILE).catch(() => null)
    let manifest = { name: project, miniworlds: null as string | null, entry: ENTRY_DEFAULT, packages: [] as string[] }
    let readable = text !== null
    try {
      if (text !== null) manifest = parseManifest(text, project)
    } catch {
      // The file does not parse, so it is rewritten from scratch below — keep what stood in it next to it first:
      // project.toml is part of the file tree and may have been edited by hand.
      readable = false
      if (text !== null) await fs.write(`${MANIFEST_FILE}.broken`, text).catch(() => {})
    }
    const next = { ...manifest, ...settings }
    // only the keys the editor owns change; comments and keys it does not know stay where they are
    await fs.write(MANIFEST_FILE, readable ? updateManifest(text as string, next) : serializeManifest(next))
  } else {
    store.set(legacyKey(project), JSON.stringify(settings))
  }
}

/** pip-style requirement lines are not validated here; micropip reports bad ones. Trim, drop empties and duplicates. */
export function cleanRequirements(list: readonly string[]): string[] {
  return [...new Set(list.map((r) => r.trim()).filter((r) => r !== ''))]
}
