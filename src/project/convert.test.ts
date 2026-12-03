import { describe, expect, it, vi } from 'vitest'
import { MemoryFs, MemoryStore } from '../workspace'
import { ConversionChanged, convertToClassFiles, previewClassConversion } from './convert'
import { detectKind } from './manifest'
import { DEFAULT_SETTINGS } from './settings'
import { LockedFs } from '../workspace/locked'

const PROGRAM = `import miniworlds as mw\n\n\nclass Welt(mw.World):\n    def on_setup(self):\n        self.add_background((226, 238, 214))\n\n\nclass Figur(mw.Circle):\n    def act(self):\n        self.move(2)\n\n\nwelt = Welt(400, 300)\nfigur = Figur((200, 150))\nwelt.run()\n`

async function legacy(main = PROGRAM) {
  const store = new MemoryStore()
  const { fs } = await store.open('Spiel')
  await fs.write('main.py', main)
  return { store, fs }
}

describe('convertToClassFiles', () => {
  it('schreibt Klassendateien, eine Startdatei mit Importen und die project.toml', async () => {
    const { fs } = await legacy()
    const outcome = await convertToClassFiles({
      fs,
      project: 'Spiel',
      entry: 'main.py',
      settings: { miniworlds: '4.4.0.18', packages: ['numpy'], entry: 'main.py' },
    })
    expect(outcome.ok).toBe(true)
    expect(outcome.manifestWritten).toBe(true)
    expect(outcome.moved.map((m) => m.name)).toEqual(['Welt', 'Figur'])
    expect(await fs.read('classes/Welt.py')).toContain('class Welt(mw.World):')
    expect(await fs.read('classes/Figur.py')).toBe('import miniworlds as mw\n\n\nclass Figur(mw.Circle):\n    def act(self):\n        self.move(2)\n')
    expect(await fs.read('main.py')).toBe('import miniworlds as mw\n\n\nfrom classes.Welt import Welt\n\n\nfrom classes.Figur import Figur\n\n\nwelt = Welt(400, 300)\nfigur = Figur((200, 150))\nwelt.run()\n')
    const manifest = await fs.read('project.toml')
    expect(manifest).toContain('4.4.0.18')
    expect(manifest).toContain('numpy')
    expect(detectKind(await fs.list())).toBe('project')
  })

  it('nimmt einen Verlaufsstand, bevor geschrieben wird, und schreibt danach nichts mehr', async () => {
    const { fs } = await legacy()
    const record = vi.fn(async () => null)
    const first = await convertToClassFiles({ fs, project: 'Spiel', entry: 'main.py', settings: DEFAULT_SETTINGS, record })
    expect(record).toHaveBeenCalledTimes(1)
    const second = await convertToClassFiles({ fs, project: 'Spiel', entry: 'main.py', settings: DEFAULT_SETTINGS, record })
    expect(second.moved).toEqual([])
    expect(second.manifestWritten).toBe(false)
    expect(record).toHaveBeenCalledTimes(1)
    expect(first.files['main.py']).toBe(await fs.read('main.py'))
  })

  it('lässt bei einem Zyklus alles, wie es war', async () => {
    const source = `class A:\n    def mach(self):\n        return B()\n\n\nclass B:\n    def mach(self):\n        return A()\n`
    const { fs } = await legacy(source)
    const outcome = await convertToClassFiles({ fs, project: 'Spiel', entry: 'main.py', settings: DEFAULT_SETTINGS })
    expect(outcome.ok).toBe(true)
    expect(outcome.files).toEqual({})
    expect(outcome.manifestWritten).toBe(false)
    expect(await fs.read('main.py')).toBe(source)
    expect(await fs.exists('project.toml')).toBe(false)
  })

  it('rührt ein Projekt mit Syntaxfehler nicht an', async () => {
    const broken = 'class A:\n    def x(self)\n        pass\n'
    const { fs } = await legacy(broken)
    const record = vi.fn(async () => null)
    const outcome = await convertToClassFiles({ fs, project: 'Spiel', entry: 'main.py', settings: DEFAULT_SETTINGS, record })
    expect(outcome.ok).toBe(false)
    expect(record).not.toHaveBeenCalled()
    expect(await fs.read('main.py')).toBe(broken)
  })
  it('rejects a stale preview without overwriting a newly created class file', async () => {
    const { fs } = await legacy()
    const expected = await previewClassConversion(fs, 'main.py')
    await fs.write('classes/Figur.py', 'another tab')
    await expect(convertToClassFiles({ fs, project: 'Spiel', entry: 'main.py', settings: DEFAULT_SETTINGS, expected }))
      .rejects.toBeInstanceOf(ConversionChanged)
    expect(await fs.read('classes/Figur.py')).toBe('another tab')
    expect(await fs.read('main.py')).toBe(PROGRAM)
  })

  it('preserves another writer’s changes when conversion rolls back', async () => {
    const raw = new MemoryFs()
    const fs = new LockedFs(raw, 'test-conversion-rollback')
    await fs.write('main.py', PROGRAM)
    const write = raw.write.bind(raw)
    let otherWrite: Promise<void> | undefined
    vi.spyOn(raw, 'write').mockImplementation(async (path, content) => {
      if (path === 'project.toml') {
        otherWrite = fs.write('main.py', 'new edit from another tab')
        throw new Error('quota')
      }
      await write(path, content)
    })
    await expect(convertToClassFiles({ fs, project: 'Spiel', entry: 'main.py', settings: DEFAULT_SETTINGS }))
      .rejects.toThrow('quota')
    await otherWrite
    expect(await fs.read('main.py')).toBe('new edit from another tab')
    expect(await fs.exists('classes/Figur.py')).toBe(false)
    expect(await fs.exists('project.toml')).toBe(false)
  })

  it('does not apply the conversion when the undo snapshot cannot be saved', async () => {
    const { fs } = await legacy()
    const record = vi.fn(async () => { throw new Error('quota') })
    await expect(convertToClassFiles({ fs, project: 'Spiel', entry: 'main.py', settings: DEFAULT_SETTINGS, record }))
      .rejects.toThrow('quota')
    expect(record).toHaveBeenCalledWith({ 'main.py': PROGRAM })
    expect(await fs.read('main.py')).toBe(PROGRAM)
    expect(await fs.exists('classes/Figur.py')).toBe(false)
  })

  it('undoes only the conversion and restores the original file bytes', async () => {
    const { fs } = await legacy()
    const original = new TextEncoder().encode('\uFEFF' + PROGRAM)
    await fs.write('main.py', original)
    await fs.write('classes/Existing.py', '# existing class folder\n')
    const { undo } = await convertToClassFiles({ fs, project: 'Spiel', entry: 'main.py', settings: DEFAULT_SETTINGS })
    expect(undo).toBeDefined()
    await fs.write('notes.txt', 'written after the split')
    await undo!()
    expect(await fs.readBytes('main.py')).toEqual(original)
    expect(await fs.read('classes/Existing.py')).toBe('# existing class folder\n')
    expect(await fs.read('notes.txt')).toBe('written after the split')
    expect(await fs.exists('classes/Figur.py')).toBe(false)
    expect(await fs.exists('project.toml')).toBe(false)
  })

  it('leaves every converted file in place when one of them has changed', async () => {
    const { fs } = await legacy()
    const { undo } = await convertToClassFiles({ fs, project: 'Spiel', entry: 'main.py', settings: DEFAULT_SETTINGS })
    await fs.write('classes/Figur.py', 'new work')
    const entry = await fs.read('main.py')
    await expect(undo!()).rejects.toBeInstanceOf(ConversionChanged)
    expect(await fs.read('main.py')).toBe(entry)
    expect(await fs.read('classes/Figur.py')).toBe('new work')
    expect(await fs.exists('classes/Welt.py')).toBe(true)
    expect(await fs.exists('project.toml')).toBe(true)
  })

})
