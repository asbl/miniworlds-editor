import { useEffect, useState } from 'preact/hooks'

/** Settings of the person using the editor (not of a project): kept in this browser. */
export interface Preferences {
  /** Which sidebar tab a project opens with. */
  sidebar: 'classes' | 'files' | 'blocks'
  /** Advanced tools are hidden unless explicitly enabled. */
  git?: boolean
  /** On import: give the classes of the start file files of their own (opt-in). */
  splitImport?: boolean
  appearance: 'system' | 'light' | 'dark'
  codeTheme: 'default' | 'solarized-light' | 'solarized-dark' | 'dracula'
}

export const DEFAULT_PREFERENCES: Preferences = { sidebar: 'classes', appearance: 'system', codeTheme: 'default' }

const KEY = 'miniworlds-editor.prefs'
const listeners = new Set<() => void>()

export function parsePreferences(text: string | null): Preferences {
  try {
    const raw = text ? (JSON.parse(text) as Partial<Preferences> | null) : null
    return {
      sidebar: raw?.sidebar === 'files' || raw?.sidebar === 'classes' || raw?.sidebar === 'blocks' ? raw.sidebar : DEFAULT_PREFERENCES.sidebar,
      appearance: raw?.appearance === 'light' || raw?.appearance === 'dark' ? raw.appearance : 'system',
      codeTheme: raw?.codeTheme === 'solarized-light' || raw?.codeTheme === 'solarized-dark' || raw?.codeTheme === 'dracula' ? raw.codeTheme : 'default',
      ...(raw?.git === true ? { git: true } : {}),
      ...(raw?.splitImport === true ? { splitImport: true } : {}),
    }
  } catch {
    return DEFAULT_PREFERENCES
  }
}

export function loadPreferences(): Preferences {
  try {
    return parsePreferences(localStorage.getItem(KEY))
  } catch {
    return DEFAULT_PREFERENCES
  }
}

export function savePreferences(next: Preferences): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    /* kept for this session only */
  }
  memory = next
  listeners.forEach((l) => l())
}

let memory: Preferences | null = null

export function usePreferences(): Preferences {
  const [value, setValue] = useState<Preferences>(() => memory ?? loadPreferences())
  useEffect(() => {
    const update = () => setValue(memory ?? loadPreferences())
    listeners.add(update)
    return () => void listeners.delete(update)
  }, [])
  return value
}
