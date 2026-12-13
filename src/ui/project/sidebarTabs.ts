import type { ProjectKind } from '../../project/manifest'
import type { SidebarTab } from './Sidebar'

export interface SidebarContext {
  kind: ProjectKind
  hasClasses: boolean
  /** Objects found in the source (used to decide whether the object list has anything to show). */
  objects: number
  /** A Python file is open: blocks and the reference can insert code into it. */
  pythonOpen: boolean
}

/**
 * Which sidebar tabs have something to show right now. `files` is always there; `search` and `history` stay reachable
 * through the tools menu in every project. Classes need a project or a class defined in the source; the object list
 * needs objects; blocks and the reference need an open Python file to insert into.
 */
export function availableSidebarTabs({ kind, hasClasses, objects, pythonOpen }: SidebarContext): SidebarTab[] {
  const tabs: SidebarTab[] = ['files']
  // 'empty' is also the state while the first project is still being read: keep the default tab stable then.
  if (kind === 'project' || kind === 'empty' || hasClasses) tabs.push('classes')
  if (objects > 0) tabs.push('objects')
  if (pythonOpen) tabs.push('blocks', 'api')
  tabs.push('search', 'history')
  return tabs
}
