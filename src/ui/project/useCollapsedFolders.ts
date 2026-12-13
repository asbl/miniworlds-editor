import { useCallback, useEffect, useState } from 'preact/hooks'

const KEY = 'miniworlds-editor.tree'

function load(project: string): ReadonlySet<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>
    const paths = raw?.[project]
    return new Set(Array.isArray(paths) ? paths.filter((path): path is string => typeof path === 'string') : [])
  } catch {
    return new Set()
  }
}

/** Closed folders, per project. Kept outside FileTree so changing a sidebar tab cannot reset them. */
export function useCollapsedFolders(project: string) {
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => load(project))

  // ProjectView is keyed by project, but the same instance may be reused when a project is reopened.
  useEffect(() => setCollapsed(load(project)), [project])
  useEffect(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, unknown>
      localStorage.setItem(KEY, JSON.stringify({ ...raw, [project]: [...collapsed] }))
    } catch {
      // private browsing or full storage: the choice still lasts for this session
    }
  }, [project, collapsed])

  const toggle = useCallback((path: string) => setCollapsed((prev) => {
    const next = new Set(prev)
    if (!next.delete(path)) next.add(path)
    return next
  }), [])
  const setAll = useCallback((paths: readonly string[]) => setCollapsed(new Set(paths)), [])

  return { collapsed, toggle, setAll }
}
