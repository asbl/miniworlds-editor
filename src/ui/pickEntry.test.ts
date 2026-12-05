import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryFs } from '../workspace'
import { ENTRY_DEFAULT } from '../project/manifest'

// the dialog is the UI: it is replaced here, so that the choice of the start file can be tested without a browser
vi.mock('./dialogs', () => ({ openDialog: vi.fn() }))
const { openDialog } = await import('./dialogs')
const { pickEntry } = await import('./pickEntry')
const dialog = vi.mocked(openDialog)

async function fsWith(files: Record<string, string>): Promise<MemoryFs> {
  const fs = new MemoryFs()
  for (const [path, text] of Object.entries(files)) await fs.write(path, text)
  return fs
}

const code = { 'spiel.py': 'welt = Welt(400, 300)\nwelt.run()\n', 'helfer.py': 'def hilfe():\n    return 1\n' }

afterEach(() => dialog.mockReset())

describe('pickEntry', () => {
  it('takes the configured start file when there is one', async () => {
    const fs = await fsWith(code)
    expect(await pickEntry(fs, ['helfer.py', 'spiel.py'], 'helfer.py', 'run.run')).toBe('helfer.py')
    expect(dialog).not.toHaveBeenCalled()
  })

  it('takes main.py when it is there', async () => {
    const fs = await fsWith({ 'main.py': 'print(1)\n', 'spiel.py': 'print(2)\n' })
    expect(await pickEntry(fs, ['main.py', 'spiel.py'], ENTRY_DEFAULT, 'run.run')).toBe('main.py')
    expect(dialog).not.toHaveBeenCalled()
  })

  it('takes the only Python file without asking', async () => {
    const fs = await fsWith({ 'spiel.py': 'print(1)\n', 'notizen.txt': 'x' })
    expect(await pickEntry(fs, ['notizen.txt', 'spiel.py'], ENTRY_DEFAULT, 'run.run')).toBe('spiel.py')
    expect(dialog).not.toHaveBeenCalled()
  })

  it('has nothing to start without a Python file', async () => {
    const fs = await fsWith({ 'notizen.txt': 'x' })
    expect(await pickEntry(fs, ['notizen.txt'], ENTRY_DEFAULT, 'run.run')).toBeNull()
    expect(dialog).not.toHaveBeenCalled()
  })

  it('asks which file starts the program, with the promising one first', async () => {
    const fs = await fsWith(code)
    dialog.mockResolvedValue({ entry: 'spiel.py' })
    expect(await pickEntry(fs, ['helfer.py', 'spiel.py'], ENTRY_DEFAULT, 'run.run')).toBe('spiel.py')
    const spec = dialog.mock.calls[0]?.[0]
    const field = spec?.fields?.[0]
    expect(field?.kind).toBe('radio')
    if (field?.kind !== 'radio') throw new Error('not a radio field')
    expect(field.initial).toBe('spiel.py') // the file that runs a world
    expect(field.options.map((option) => option.value)).toEqual(['spiel.py', 'helfer.py'])
    expect(field.options[0]?.hint).toBeTruthy() // and it says why
    expect(field.options[1]?.hint).toBeUndefined()
    expect(spec?.submit).toBe('run.run')
  })

  it('refuses an answer that is not in the list, and a cancelled dialog', async () => {
    const fs = await fsWith(code)
    dialog.mockResolvedValue({ entry: '../evil.py' })
    expect(await pickEntry(fs, ['helfer.py', 'spiel.py'], ENTRY_DEFAULT, 'run.run')).toBeNull()
    dialog.mockResolvedValue(null)
    expect(await pickEntry(fs, ['helfer.py', 'spiel.py'], ENTRY_DEFAULT, 'run.run')).toBeNull()
    dialog.mockResolvedValue({})
    expect(await pickEntry(fs, ['helfer.py', 'spiel.py'], ENTRY_DEFAULT, 'run.run')).toBeNull()
  })

  it('still asks when a big file cannot be read for a ranking', async () => {
    const fs = new MemoryFs()
    await fs.write('gross.py', 'x'.repeat(600 * 1024))
    await fs.write('klein.py', 'print(1)\n')
    dialog.mockResolvedValue({ entry: 'klein.py' })
    expect(await pickEntry(fs, ['gross.py', 'klein.py'], ENTRY_DEFAULT, 'dialog.ok')).toBe('klein.py')
    const spec = dialog.mock.calls[0]?.[0]
    expect(spec?.submit).toBe('dialog.ok')
    expect(spec?.fields?.[0]?.kind).toBe('radio')
  })
})
