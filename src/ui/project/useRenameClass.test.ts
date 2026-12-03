import { describe, expect, it, vi } from 'vitest'
import { MemoryStore } from '../../workspace'
import { useRenameClass } from './useRenameClass'
import { openDialog } from '../dialogs'

vi.mock('../dialogs', async (importOriginal) => ({
  ...await importOriginal<typeof import('../dialogs')>(),
  openDialog: vi.fn(async () => null),
}))

/** Only what the hook touches: the class in the diagram, its meta journal, the history and the console note. */
async function setup(store: MemoryStore, name: string) {
  const { fs } = await store.open(name)
  const notes: string[] = []
  const rename = useRenameClass({
    fs,
    session: null,
    kind: 'project',
    runner: { note: (text: string) => notes.push(text) } as never,
    classModel: { model: { classes: [{ name: 'Alt' }] } } as never,
    metaApi: { metaRef: { current: { journal: [] } }, setMeta: () => {} } as never,
    historyApi: { record: async () => {} } as never,
    refresh: async () => {},
    onRenamed: () => {},
  })
  return { fs, rename, notes }
}

describe('renameClassDialog', () => {
  it('works on the files as they are after the dialog, not on what was read before it', async () => {
    const store = new MemoryStore()
    const { fs, rename } = await setup(store, 'spiel')
    await fs.write('main.py', 'class Alt:\n    pass\n')
    vi.mocked(openDialog).mockImplementationOnce(async () => {
      // another tab (or a shared project) writes while the dialog is open
      await fs.write('main.py', 'class Alt:\n    pass\n\n\nX = 1\n')
      return { name: 'Neu' }
    })
    await rename({ name: 'Alt' } as never)
    expect(await fs.read('main.py')).toBe('class Neu:\n    pass\n\n\nX = 1\n')
  })

  it('leaves the files alone when the dialog is cancelled', async () => {
    const store = new MemoryStore()
    const { fs, rename } = await setup(store, 'spiel')
    await fs.write('main.py', 'class Alt:\n    pass\n')
    vi.mocked(openDialog).mockResolvedValueOnce(null)
    await rename({ name: 'Alt' } as never)
    expect(await fs.read('main.py')).toBe('class Alt:\n    pass\n')
  })
})
