import { describe, expect, it } from 'vitest'
import type { FileEntry } from '../workspace'
import { buildTree, filterTree, type Node } from './FileTree'

const entries: FileEntry[] = [
  { path: 'classes', kind: 'dir' },
  { path: 'classes/Figur.py', kind: 'file' },
  { path: 'classes/Spielfeld.py', kind: 'file' },
  { path: 'images', kind: 'dir' },
  { path: 'images/held.png', kind: 'file' },
  { path: 'main.py', kind: 'file' },
  { path: 'project.toml', kind: 'file' },
]

const paths = (nodes: readonly Node[]): string[] => nodes.flatMap((node) => [node.path, ...paths(node.children)])

describe('file tree', () => {
  it('puts folders before files, each alphabetical', () => {
    expect(buildTree(entries).map((node) => node.path)).toEqual(['classes', 'images', 'main.py', 'project.toml'])
    expect(buildTree(entries)[0]?.children.map((node) => node.path)).toEqual(['classes/Figur.py', 'classes/Spielfeld.py'])
  })

  it('keeps the parent folders of a matching file', () => {
    expect(paths(filterTree(buildTree(entries), 'spiel'))).toEqual(['classes', 'classes/Spielfeld.py'])
  })

  it('finds files by any part of their path', () => {
    expect(paths(filterTree(buildTree(entries), 'classes/figur'))).toEqual(['classes', 'classes/Figur.py'])
  })

  it('keeps every child of a matching folder', () => {
    expect(paths(filterTree(buildTree(entries), 'images'))).toEqual(['images', 'images/held.png'])
  })

  it('shows nothing when nothing matches', () => {
    expect(filterTree(buildTree(entries), 'unknown')).toEqual([])
  })
})
