import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryFs, MemoryStore, type Fs } from '../workspace'
import { Session, type Surface } from './session'

/** A file system whose next writes fail, like a full disk or a blocked site storage. */
class FlakyFs implements Fs {
  failWrites = 0
  waitFor: Promise<void> | null = null
  constructor(readonly inner: MemoryFs) {}
  list() {
    return this.inner.list()
  }
  read(path: string) {
    return this.inner.read(path)
  }
  readBytes(path: string) {
    return this.inner.readBytes(path)
  }
  async write(path: string, content: string | Uint8Array) {
    const wait = this.waitFor
    if (wait) {
      this.waitFor = null
      await wait
    }
    if (this.failWrites > 0) {
      this.failWrites--
      throw new Error('quota')
    }
    return this.inner.write(path, content)
  }
  exists(path: string) {
    return this.inner.exists(path)
  }
  remove(path: string) {
    return this.inner.remove(path)
  }
  rename(from: string, to: string) {
    return this.inner.rename(from, to)
  }
}

function fakeSurface() {
  const calls: string[] = []
  const surface: Surface = {
    show: (p, t) => calls.push(`show ${p}:${t}`),
    clear: () => calls.push('clear'),
    forget: (p) => calls.push(`forget ${p}`),
    reveal: (l, c, n) => calls.push(`reveal ${l}:${c}+${n}`),
    markError: () => {},
    clearErrors: () => {},
  }
  return { surface, calls }
}

describe('Session', () => {
  let fs: MemoryFs
  let calls: string[]
  let session: Session
  beforeEach(async () => {
    vi.useFakeTimers()
    fs = new MemoryFs()
    await fs.write('a.py', 'A')
    await fs.write('b.py', 'B')
    const f = fakeSurface()
    calls = f.calls
    session = new Session(fs, f.surface, 500)
  })
  afterEach(() => vi.useRealTimers())

  it('opens tabs once and shows the active file', async () => {
    await session.open('a.py')
    await session.open('b.py')
    await session.open('a.py')
    expect(session.state.open).toEqual(['a.py', 'b.py'])
    expect(session.state.active).toBe('a.py')
    expect(calls).toContain('show b.py:B')
  })

  it('autosaves after the delay and clears the dirty flag', async () => {
    await session.open('a.py')
    session.edit('a.py', 'A2')
    expect(session.state.dirty.has('a.py')).toBe(true)
    expect(await fs.read('a.py')).toBe('A')
    await vi.advanceTimersByTimeAsync(600)
    expect(await fs.read('a.py')).toBe('A2')
    expect(session.state.dirty.size).toBe(0)
  })

  it('exposes pending texts for a backup', async () => {
    await session.open('a.py')
    session.edit('a.py', 'A2')
    expect(session.pendingTexts()).toEqual({ 'a.py': 'A2' })
    session.dispose()
  })

  it('keeps a stale edit for ZIP rescue without overwriting the first writer', async () => {
    const store = new MemoryStore()
    const shared = (await store.open('Probe')).fs
    await shared.write('main.py', 'initial')
    const first = new Session(shared, fakeSurface().surface)
    const second = new Session((await store.open('Probe')).fs, fakeSurface().surface)
    await Promise.all([first.open('main.py'), second.open('main.py')])
    first.edit('main.py', 'one')
    second.edit('main.py', 'two')
    expect(await Promise.all([first.save('main.py'), second.save('main.py')])).toEqual([true, false])
    await expect(second.saveAll()).rejects.toThrow('save-failed')
    expect(second.conflicts.has('main.py')).toBe(true)
    expect(second.pendingTexts()).toEqual({ 'main.py': 'two' })
    expect(await shared.read('main.py')).toBe('one')
    await second.discardConflict('main.py')
    expect(second.pendingTexts()).toEqual({})
    expect(second.state.failed.size).toBe(0)
    second.edit('main.py', 'after reload')
    await second.saveAll()
    expect(await shared.read('main.py')).toBe('after reload')
  })

  it('does not resurrect deleted files or abandon a conflicting draft on close', async () => {
    await session.open('a.py')
    await fs.remove('a.py')
    session.edit('a.py', 'draft')
    await session.close('a.py')
    expect(session.state.open).toContain('a.py')
    expect(await fs.exists('a.py')).toBe(false)
    await session.discardConflict('a.py')
    expect(session.state.open).toEqual([])
    expect(session.conflicts.size).toBe(0)
  })

  it('shows unsaved edits when switching tabs back and forth', async () => {
    await session.open('a.py')
    session.edit('a.py', 'A2')
    await session.open('b.py')
    await session.show('a.py')
    expect(calls.at(-1)).toBe('show a.py:A2')
  })

  it('saves pending edits when a tab is closed and activates a neighbour', async () => {
    await session.open('a.py')
    await session.open('b.py')
    session.edit('b.py', 'B2')
    await session.close('b.py')
    expect(await fs.read('b.py')).toBe('B2')
    expect(session.state.active).toBe('a.py')
    await session.close('a.py')
    expect(session.state.active).toBeNull()
    expect(calls.at(-1)).toBe('clear')
  })

  it('keeps the file dirty when an edit arrives while saving', async () => {
    await session.open('a.py')
    session.edit('a.py', 'A2')
    const saving = session.save('a.py')
    session.edit('a.py', 'A3')
    await saving
    expect(session.state.dirty.has('a.py')).toBe(true)
    await vi.advanceTimersByTimeAsync(600)
    expect(await fs.read('a.py')).toBe('A3')
  })

  it('does not open binary files in the text editor', async () => {
    await fs.write('images/x.png', new Uint8Array([1]))
    await session.open('a.py')
    await session.open('images/x.png')
    expect(session.state.active).toBe('images/x.png')
    expect(calls.at(-1)).toBe('clear')
  })

  it('reveals a search hit', async () => {
    await session.open('a.py', { line: 3, column: 2, length: 4 })
    expect(calls.at(-1)).toBe('reveal 3:2+4')
  })

  it('writeText replaces pending edits and refreshes the editor', async () => {
    await session.open('a.py')
    session.edit('a.py', 'typed')
    await session.writeText('a.py', 'generated')
    expect(await fs.read('a.py')).toBe('generated')
    expect(session.state.dirty.size).toBe(0)
    expect(calls.at(-1)).toBe('show a.py:generated')
  })

  it('removed closes tabs below a folder and drops their edits', async () => {
    await fs.write('d/x.py', 'X')
    await session.open('d/x.py')
    session.edit('d/x.py', 'X2')
    await fs.remove('d')
    await session.removed('d')
    expect(session.state.open).toEqual([])
    await vi.advanceTimersByTimeAsync(600) // must not resurrect the file
    expect(await fs.exists('d/x.py')).toBe(false)
  })

  it('moved keeps the tab under the new name', async () => {
    await fs.write('d/x.py', 'X')
    await session.open('d/x.py')
    await fs.write('e/x.py', 'X')
    await fs.remove('d')
    await session.moved('d', 'e')
    expect(session.state.open).toEqual(['e/x.py'])
    expect(session.state.active).toBe('e/x.py')
    expect(calls.at(-1)).toBe('show e/x.py:X')
  })

  it('moved carries an unsaved edit to the new name', async () => {
    await fs.write('d/x.py', 'X')
    await session.open('d/x.py')
    session.edit('d/x.py', 'typed')
    await fs.write('e/x.py', 'X')
    await fs.remove('d')
    await session.moved('d', 'e')
    expect(calls.at(-1)).toBe('show e/x.py:typed')
    await vi.advanceTimersByTimeAsync(600)
    expect(await fs.read('e/x.py')).toBe('typed')
    expect(await fs.exists('d/x.py')).toBe(false)
  })
})

describe('Session with a failing file system', () => {
  let warn: ReturnType<typeof vi.spyOn>
  beforeEach(() => {
    vi.useFakeTimers()
    warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })
  afterEach(() => {
    warn.mockRestore()
    vi.useRealTimers()
  })

  function make(retryDelays: readonly number[] = [1000, 5000]) {
    const inner = new MemoryFs()
    const fs = new FlakyFs(inner)
    const { surface } = fakeSurface()
    const session = new Session(fs, surface, 500, fs, retryDelays)
    return { inner, fs, session }
  }

  it('keeps the edit, marks the file and saves it on the next automatic attempt', async () => {
    const { inner, fs, session } = make()
    await inner.write('a.py', 'A')
    await session.open('a.py')
    fs.failWrites = 1
    session.edit('a.py', 'A2')
    await vi.advanceTimersByTimeAsync(600)
    expect(session.state.dirty.has('a.py')).toBe(true)
    expect(session.state.failed.has('a.py')).toBe(true)
    expect(await inner.read('a.py')).toBe('A')
    await vi.advanceTimersByTimeAsync(1100)
    expect(await inner.read('a.py')).toBe('A2')
    expect(session.state.dirty.size).toBe(0)
    expect(session.state.failed.size).toBe(0)
    session.dispose()
  })

  it('retries on request after the automatic attempts are used up', async () => {
    const { inner, fs, session } = make([])
    await inner.write('a.py', 'A')
    await session.open('a.py')
    fs.failWrites = 1
    session.edit('a.py', 'A2')
    await vi.advanceTimersByTimeAsync(600)
    expect(session.state.failed.has('a.py')).toBe(true)
    await session.retryAll()
    expect(await inner.read('a.py')).toBe('A2')
    expect(session.state.failed.size).toBe(0)
    session.dispose()
  })

  it('does not lose an edit that arrives while writeText is writing', async () => {
    const { inner, fs, session } = make()
    await inner.write('a.py', 'A')
    await session.open('a.py')
    let release!: () => void
    fs.waitFor = new Promise<void>((resolve) => (release = resolve))
    const writing = session.writeText('a.py', 'generated')
    session.edit('a.py', 'typed')
    release()
    await writing
    expect(await session.readText('a.py')).toBe('typed')
    await vi.advanceTimersByTimeAsync(600)
    expect(await inner.read('a.py')).toBe('typed')
    session.dispose()
  })

  it('does not lose a typed edit when writeText fails', async () => {
    const { inner, fs, session } = make()
    await inner.write('a.py', 'A')
    await session.open('a.py')
    session.edit('a.py', 'typed')
    fs.failWrites = 1
    await expect(session.writeText('a.py', 'generated')).rejects.toThrow('quota')
    expect(await session.readText('a.py')).toBe('typed')
    expect(session.state.failed.has('a.py')).toBe(true)
    // the earlier autosave timer still runs and stores the typed text, not the failed generated one
    await vi.advanceTimersByTimeAsync(600)
    expect(await inner.read('a.py')).toBe('typed')
    expect(session.state.failed.size).toBe(0)
    session.dispose()
  })
  it('does not let a queued autosave put old text back after a generated write', async () => {
    const { inner, fs, session } = make()
    await inner.write('a.py', 'A')
    await session.open('a.py')
    session.edit('a.py', 'old pending edit')
    let release!: () => void
    fs.waitFor = new Promise<void>((resolve) => (release = resolve))
    const writing = session.writeText('a.py', 'generated')
    const save = session.save('a.py')
    release()
    await Promise.all([writing, save, session.saveAll(), session.saveAll()])
    expect(await inner.read('a.py')).toBe('generated')
    expect(session.state.dirty.size).toBe(0)
    session.dispose()
  })

})
