import { describe, expect, it, vi } from 'vitest'
import { MemoryStore } from '../workspace'
import { importProjectDropped, importProjectFiles, importProjectZip } from './projectOps'

import { openDialog } from './dialogs'
import { t } from '../i18n'
import { loadSettings, browserKeyValue } from '../project/settings'
import { zipSync, strToU8 } from 'fflate'

vi.mock('./dialogs', async (importOriginal) => ({
  ...await importOriginal<typeof import('./dialogs')>(),
  openDialog: vi.fn(async () => null),
}))

const file = (name: string, text: string) => new File([text], name)

describe('importProjectFiles', () => {
  it('one Python file becomes main.py of a project named after it', async () => {
    const store = new MemoryStore()
    const name = await importProjectFiles(store, [file('mein_spiel.py', 'print(1)\n')])
    expect(name).toBe('mein_spiel')
    const { fs } = await store.open('mein_spiel')
    expect(await fs.read('main.py')).toBe('print(1)\n')
    expect((await fs.list()).map((e) => e.path)).toEqual(['main.py'])
  })

  it('several files keep their names, so that imports between them keep working', async () => {
    const store = new MemoryStore()
    await importProjectFiles(store, [file('main.py', 'import helfer\n'), file('helfer.py', 'X = 1\n')])
    const { fs } = await store.open('main')
    expect((await fs.list()).map((e) => e.path).sort()).toEqual(['helfer.py', 'main.py'])
  })

  it('does not rename the single Python file when a main.py comes along with other files', async () => {
    const store = new MemoryStore()
    await importProjectFiles(store, [file('main.py', 'a'), file('bild.png', 'x')])
    const { fs } = await store.open('main')
    expect((await fs.list()).map((e) => e.path).sort()).toEqual(['bild.png', 'main.py'])
  })

  it('never overwrites: a second import of the same file is a second project', async () => {
    const store = new MemoryStore()
    expect(await importProjectFiles(store, [file('spiel.py', 'a')])).toBe('spiel')
    expect(await importProjectFiles(store, [file('spiel.py', 'b')])).toBe('spiel 2')
    expect(await (await store.open('spiel')).fs.read('main.py')).toBe('a')
  })

  it('skips what is not part of a program (editor leftovers) and returns null for nothing', async () => {
    const store = new MemoryStore()
    expect(await importProjectFiles(store, [file('.DS_Store', 'x')])).toBeNull()
    expect(await store.list()).toEqual([])
  })

  it('teilt die Klassen auf Wunsch in eigene Dateien (Diagramm)', async () => {
    const store = new MemoryStore()
    const source = 'class A:\n    pass\n\n\nclass B:\n    pass\n\n\nA()\n'
    vi.mocked(openDialog).mockResolvedValueOnce({})
    const name = await importProjectFiles(store, [file('spiel.py', source)], { split: true })
    expect(name).toBe('spiel')
    const { fs } = await store.open('spiel')
    expect((await fs.list()).filter((e) => e.kind === 'file').map((e) => e.path).sort()).toEqual(['classes/A.py', 'classes/B.py', 'main.py', 'project.toml'])
    expect(await fs.read('main.py')).toBe('from classes.A import A\n\n\nfrom classes.B import B\n\n\nA()\n')
    expect(await fs.read('classes/B.py')).toBe('class B:\n    pass\n')
  })
  it('stores the chosen ZIP entry when main.py is missing', async () => {
    const store = new MemoryStore()
    const archive = zipSync({ 'start.py': strToU8('print("game")'), 'helper.py': strToU8('x = 1') })
    vi.mocked(openDialog).mockResolvedValueOnce({ entry: 'start.py' })
    const name = await importProjectZip(store, new File([new Uint8Array(archive)], 'zip-with-entry.zip'))
    const { fs } = await store.open(name!)
    expect((await loadSettings(fs, 'other', name!, browserKeyValue())).entry).toBe('start.py')
  })

  it('offers the path correction of an imported reference and writes it when it is taken', async () => {
    const store = new MemoryStore()
    vi.mocked(openDialog).mockImplementationOnce(async (spec) => {
      // the import check names the reference and offers the correction: press it, as a pupil would
      expect(spec.extra?.map((button) => button.label)).toEqual([t('project.check.fixAssets')])
      spec.extra?.[0]?.onClick()
      return null
    })
    // keep the picture in a folder of its own, the way an imported project brings it, and write the path with backslashes
    const picture = new File(['PNG'], 'hai.png')
    Object.defineProperty(picture, 'name', { value: 'bilder/hai.png' })
    const name = await importProjectFiles(store, [file('spiel.py', 'b = "Bilder\\Hai.PNG"\n'), picture])
    expect(name).toBe('spiel')
    const { fs } = await store.open('spiel')
    // the only Python file becomes main.py; its reference now names the picture where it really is
    expect(await fs.read('main.py')).toBe('b = "bilder/hai.png"\n')
  })

  it('keeps the original import when conversion fails', async () => {
    const store = new MemoryStore()
    const open = store.open.bind(store)
    vi.spyOn(store, 'open').mockImplementation(async (name) => {
      const workspace = await open(name)
      vi.spyOn(workspace.history!, 'exclusive').mockRejectedValue(new Error('quota'))
      return workspace
    })
    const source = 'class Player: pass\n'
    vi.mocked(openDialog).mockResolvedValueOnce({})
    const name = await importProjectFiles(store, [file('with-blocked-class-dir.py', source)], { split: true })
    expect(name).toBe('with-blocked-class-dir')
    expect(await store.list()).toContain(name)
    const imported = (await open(name!)).fs
    expect(await imported.read('main.py')).toBe(source)
    expect(await imported.exists('classes/Player.py')).toBe(false)
  })

})

describe('importProjectDropped', () => {
  it('returns null when nothing was dropped', async () => {
    expect(await importProjectDropped(new MemoryStore(), [])).toBeNull()
  })
})
