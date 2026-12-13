import { describe, expect, it } from 'vitest'
import { availableSidebarTabs } from './sidebarTabs'

describe('availableSidebarTabs', () => {
  it('offers the working tabs and the tools for a project with Python and objects', () => {
    expect(availableSidebarTabs({ kind: 'project', hasClasses: true, objects: 3, pythonOpen: true }))
      .toEqual(['files', 'classes', 'objects', 'blocks', 'api', 'search', 'history'])
  })

  it('keeps the default tab while a project is still loading', () => {
    expect(availableSidebarTabs({ kind: 'empty', hasClasses: false, objects: 0, pythonOpen: false }))
      .toEqual(['files', 'classes', 'search', 'history'])
  })

  it('hides the class diagram for a single file without classes', () => {
    expect(availableSidebarTabs({ kind: 'legacy', hasClasses: false, objects: 0, pythonOpen: true }))
      .toEqual(['files', 'blocks', 'api', 'search', 'history'])
  })

  it('offers classes defined in a single file even without instances', () => {
    for (const kind of ['legacy', 'other'] as const) {
      expect(availableSidebarTabs({ kind, hasClasses: true, objects: 0, pythonOpen: true }))
        .toEqual(['files', 'classes', 'blocks', 'api', 'search', 'history'])
    }
  })

  it('hides inserts when no Python file is open', () => {
    expect(availableSidebarTabs({ kind: 'project', hasClasses: false, objects: 0, pythonOpen: false }))
      .toEqual(['files', 'classes', 'search', 'history'])
  })

  it('shows the object list for an objects-first project', () => {
    expect(availableSidebarTabs({ kind: 'legacy', hasClasses: false, objects: 2, pythonOpen: true }))
      .toEqual(['files', 'objects', 'blocks', 'api', 'search', 'history'])
  })

  it('always keeps search and history reachable', () => {
    for (const kind of ['project', 'legacy', 'empty', 'other'] as const) {
      const tabs = availableSidebarTabs({ kind, hasClasses: false, objects: 0, pythonOpen: false })
      expect(tabs).toContain('files')
      expect(tabs).toContain('search')
      expect(tabs).toContain('history')
    }
  })
})
