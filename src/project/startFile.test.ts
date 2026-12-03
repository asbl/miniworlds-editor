import { describe, expect, it } from 'vitest'
import { rankStartFiles, startFileToOpen } from './startFile'

const candidate = (path: string, text = '') => ({ path, text })

describe('which Python file starts an imported program', () => {
  it('prefers the file that starts a world', () => {
    const ranked = rankStartFiles([
      candidate('helfer.py', 'def hilfe():\n    return 1\n'),
      candidate('spiel.py', 'welt = Welt(400, 300)\nwelt.run()\n'),
    ])
    expect(ranked.map((r) => r.path)).toEqual(['spiel.py', 'helfer.py'])
    expect(ranked[0]?.reason).toBe('runs')
    expect(ranked[1]?.reason).toBeNull()
  })

  it('knows the __main__ guard and puts it above a promising file name', () => {
    const ranked = rankStartFiles([
      candidate('main.py', 'import miniworlds as mw\nX = 1\n'),
      candidate('unbenannt.py', 'if __name__ == "__main__":\n    spielen()\n'),
    ])
    expect(ranked[0]?.path).toBe('unbenannt.py')
    expect(ranked[0]?.reason).toBe('main-guard')
    expect(ranked[1]?.reason).toBe('name')
  })

  it('reads a name like spiel.py as a hint when nothing else speaks for a file', () => {
    expect(rankStartFiles([candidate('bilder.py', 'A = 1\n'), candidate('spiel.py', 'B = 2\n')])[0]).toEqual({
      path: 'spiel.py',
      reason: 'name',
      size: 6,
    })
  })

  it('falls back to the bigger program, then to the name, so that the order is steady', () => {
    const ranked = rankStartFiles([candidate('z.py', 'A = 1\n'), candidate('a.py', '# viel Code\n'.repeat(5))])
    expect(ranked.map((r) => r.path)).toEqual(['a.py', 'z.py'])
    expect(ranked.every((r) => r.reason === null)).toBe(true)
  })

  it('has nothing to suggest for no files', () => {
    expect(rankStartFiles([])).toEqual([])
  })
})

describe('startFileToOpen', () => {
  const entries = [
    { path: 'bilder', kind: 'dir' as const },
    { path: 'bilder/hai.png', kind: 'file' as const },
    { path: 'helfer.py', kind: 'file' as const },
    { path: 'spiel.py', kind: 'file' as const },
  ]

  it('shows the start file that was chosen once', () => {
    expect(startFileToOpen(entries, 'spiel.py')).toBe('spiel.py')
  })

  it('falls back to main.py, then to the first file', () => {
    expect(startFileToOpen([...entries, { path: 'main.py', kind: 'file' as const }], 'spiel.py')).toBe('spiel.py')
    expect(startFileToOpen([...entries, { path: 'main.py', kind: 'file' as const }], 'weg.py')).toBe('main.py')
    expect(startFileToOpen(entries, 'main.py')).toBe('bilder/hai.png')
  })

  it('has nothing to open in an empty project', () => {
    expect(startFileToOpen([], 'main.py')).toBeNull()
  })
})
