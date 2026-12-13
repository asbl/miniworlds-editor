import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryFs, MemoryStore } from '../workspace'
import { BackendClient, decode, encode, type RemoteProject } from './client'
import { BackendConnection, BackendProjects } from './projects'
import { parseAppConfig } from '../config/appConfig'
import { conflictPreview, restoreVersion, serverVersion, thin } from './server'

class TestStorage implements Storage {
  private data = new Map<string, string>()
  get length() { return this.data.size }
  clear() { this.data.clear() }
  getItem(key: string) { return this.data.get(key) ?? null }
  key(index: number) { return [...this.data.keys()][index] ?? null }
  removeItem(key: string) { this.data.delete(key); delete (this as unknown as Record<string, unknown>)[key] }
  setItem(key: string, value: string) { this.data.set(key, String(value)); Object.defineProperty(this, key, { value: String(value), enumerable: true, configurable: true }) }
}
const project = (): RemoteProject => ({ project_id: 3, title: 'Projekt', revision: 1, read_only: false, read_only_reason: null,
  code_expires_at: null, password_protected: false, save: { source: 'print(1)', db: null }, media: [], tasks: [] })
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
const sessions: BackendConnection[] = []
afterEach(() => { sessions.forEach(s => s.dispose()); sessions.length = 0; vi.unstubAllGlobals(); vi.useRealTimers() })

async function connection(fetcher: typeof fetch, p = project()) {
  const fs = new MemoryFs(); await fs.write('main.py', 'print(1)')
  const meta = new TestStorage()
  const data = { id: p.project_id, revision: p.revision, dirty: false, project: p }
  meta.setItem('test', JSON.stringify(data))
  const conn = new BackendConnection('Test', { kind: 'memory', fs }, new BackendClient('https://backend.test', 'secret', fetcher), data, meta, 'test')
  sessions.push(conn)
  return { conn, fs, meta }
}

describe('optional backend', () => {
  it('defaults to independent local storage and accepts only safe deployment addresses', () => {
    for (const value of [undefined, null, 'javascript:alert(1)', 'http://remote.test', 'https://user:pass@test', 'https://test/?token=oops'])
      expect(parseAppConfig({ backendUrl: value }, 'https://editor.test/').backendUrl).toBeNull()
    expect(parseAppConfig({ backendUrl: 'https://backend.test/' }, 'https://editor.test/').backendUrl).toBe('https://backend.test')
    expect(parseAppConfig({ backendUrl: 'http://localhost:8000' }, 'http://localhost/').backendUrl).toBe('http://localhost:8000')
  })
  it('sends scoped tokens in headers and excludes cookies and caches', async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => json({ ok: true }))
    const client = new BackendClient('https://backend.test', 'secret', fetcher)
    await client.json('/api/play/project')
    expect(fetcher.mock.calls[0]?.[0]).toBe('https://backend.test/api/play/project')
    expect(fetcher.mock.calls[0]?.[1]).toMatchObject({ credentials: 'omit', cache: 'no-store', redirect: 'error', headers: { Authorization: 'Bearer secret' } })
    await client.json('/api/claim', 'POST', { code: 'CODE' })
    expect(fetcher.mock.calls[1]?.[1]?.headers).not.toHaveProperty('Authorization')
  })
  it('round trips binary files larger than a JS argument limit', () => {
    const bytes = Uint8Array.from({ length: 150000 }, (_, n) => n % 256)
    expect(decode(encode(bytes))).toEqual(bytes)
  })
  it('keeps failed saves locally across reopening, including deletions and multiple files', async () => {
    const failed = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline'))
    const { conn, fs, meta } = await connection(failed)
    await conn.workspace.fs.write('classes/Crab.py', 'class Crab: pass')
    await conn.workspace.fs.write('sound.bin', new Uint8Array([0, 255]))
    await conn.workspace.fs.remove('main.py')
    await conn.sync()
    expect(conn.status).toBe('offline'); expect(conn.dirty).toBe(true)
    const send = vi.fn<typeof fetch>().mockResolvedValue(json({ revision: 2 }))
    const restored = new BackendConnection('Test', { kind: 'memory', fs }, new BackendClient('https://backend.test', 'token', send), JSON.parse(meta.getItem('test')!), meta, 'test')
    sessions.push(restored)
    await restored.sync()
    const body = JSON.parse(send.mock.calls[0]![1]!.body as string)
    expect(body.base_revision).toBe(1)
    expect(decode(body.files['classes/Crab.py'])).toEqual(new TextEncoder().encode('class Crab: pass'))
    expect(decode(body.files['sound.bin'])).toEqual(new Uint8Array([0, 255]))
    expect(body.files).not.toHaveProperty('main.py')
    expect(restored.dirty).toBe(false)
  })
  it('never overwrites a newer server after a conflict, and keeps later edits', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(json({ detail: 'newer version' }, 409))
    const { conn, fs } = await connection(send)
    await conn.workspace.fs.write('main.py', 'local = 2')
    await conn.sync()
    expect(conn.status).toBe('conflict')
    await conn.workspace.fs.write('main.py', 'local = 3')
    await conn.sync()
    expect(send).toHaveBeenCalledTimes(1)
    expect(await fs.read('main.py')).toBe('local = 3')
    expect(conn.dirty).toBe(true)
  })
  it('retains the local draft when the deployed backend requires a different API version', async () => {
    const send = vi.fn<typeof fetch>().mockResolvedValue(json({ detail: 'Editor und Backend aktualisieren' }, 426))
    const { conn, fs } = await connection(send)
    await conn.workspace.fs.write('main.py', 'my unsaved work')
    await conn.sync()
    expect(conn.dirty).toBe(true)
    expect(conn.revision).toBe(1)
    expect(conn.error).toContain('aktualisieren')
    expect(await fs.read('main.py')).toBe('my unsaved work')
  })
  it('blocks changed files for read-only projects but permits reads and identical metadata writes', async () => {
    const { conn } = await connection(vi.fn(), { ...project(), read_only: true })
    expect(await conn.workspace.fs.read('main.py')).toBe('print(1)')
    await conn.workspace.fs.write('main.py', 'print(1)')
    await expect(conn.workspace.fs.write('main.py', 'changed')).rejects.toThrow('Schreibgeschützt')
    await expect(conn.workspace.fs.remove('main.py')).rejects.toThrow()
    expect(conn.dirty).toBe(false)
  })
  it('preserves boolean task drafts offline, without accepting free text', async () => {
    const p = project(); p.tasks = [{ assignment_id: 9, title: 'Aufgabe', description: '', status: 'open', version: 2, items: [{ id: 4, kind: 'checkbox', prompt: 'Fertig' }], answers: {} }]
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('offline'))
    const { conn, meta } = await connection(fetcher, p)
    await conn.answer(9, 4, true)
    expect(conn.dirty).toBe(true)
    expect(JSON.parse(meta.getItem('test')!).answerDrafts['9']).toEqual({ base_version: 2, answers: { '4': { checked: true } } })
    fetcher.mockResolvedValue(json({ version: 3 }))
    await conn.retry()
    expect(conn.dirty).toBe(false)
    expect(conn.project.tasks[0]?.version).toBe(3)
  })
  it('retains new personal code and token when a template is consumed but download fails', async () => {
    const meta = new TestStorage(), secrets = new TestStorage(), store = new MemoryStore()
    const send = vi.fn<typeof fetch>().mockResolvedValueOnce(json({ token: 'token', project_id: 3, personal_code: 'PERSONAL' })).mockRejectedValue(new TypeError('offline'))
    vi.stubGlobal('fetch', send)
    const manager = new BackendProjects(store, 'https://backend.test', meta, secrets)
    await expect(manager.claim('TEMPLATE', '')).rejects.toThrow('offline')
    expect(manager.pendingCodes()).toEqual([{ name: 'Server-Projekt 3', code: 'PERSONAL' }])
    expect(JSON.stringify(meta)).not.toContain('PERSONAL')
    send.mockResolvedValue(json(project()))
    const resumed = await manager.resume('Server-Projekt 3'); sessions.push(resumed!)
    expect(await resumed!.workspace.fs.read('main.py')).toBe('print(1)')
  })
  it('does not overwrite a pending draft when reconnecting to a changed server', async () => {
    const meta = new TestStorage(), secrets = new TestStorage(), store = new MemoryStore()
    const send = vi.fn<typeof fetch>().mockImplementation(async path => String(path).endsWith('/claim') ? json({ token: 'token', project_id: 3 }) : json(project()))
    vi.stubGlobal('fetch', send)
    const manager = new BackendProjects(store, 'https://backend.test', meta, secrets)
    await manager.claim('CODE', '')
    const first = await manager.open('Server-Projekt 3', await store.open('Server-Projekt 3')); sessions.push(first!)
    await first!.workspace.fs.write('main.py', 'my draft')
    send.mockResolvedValue(json({ ...project(), revision: 5, save: { source: 'someone else', db: null } }))
    const second = await manager.resume('Server-Projekt 3'); sessions.push(second!)
    expect(await second!.workspace.fs.read('main.py')).toBe('my draft')
    expect(second!.revision).toBe(1)
  })
  it('never overwrites an unrelated local project with the same name', async () => {
    const meta = new TestStorage(), secrets = new TestStorage(), store = new MemoryStore()
    await (await store.open('Server-Projekt 3')).fs.write('main.py', 'local project')
    vi.stubGlobal('fetch', vi.fn<typeof fetch>().mockImplementation(async path => String(path).endsWith('/claim') ? json({ token: 'token', project_id: 3 }) : json(project())))
    const manager = new BackendProjects(store, 'https://backend.test', meta, secrets)
    const result = await manager.claim('CODE', '')
    expect(result.name).toBe('Server-Projekt 3 (2)')
    expect(await (await store.open('Server-Projekt 3')).fs.read('main.py')).toBe('local project')
    const conn = await manager.open(result.name, await store.open(result.name)); sessions.push(conn!)
    expect((await manager.claim('CODE', '')).name).toBe(result.name)
    const fresh = await manager.open(result.name, await store.open(result.name)); sessions.push(fresh!)
    await manager.logout(fresh!)
    expect(Object.keys(secrets).filter(k => k.startsWith('miniworlds-backend:'))).toEqual([])
  })
  it('removes local project and credentials on logout and stores large files outside localStorage', async () => {
    const meta = new TestStorage(), secrets = new TestStorage(), store = new MemoryStore()
    const send = vi.fn<typeof fetch>().mockImplementation(async path => String(path).endsWith('/claim') ? json({ token: 'token', project_id: 3 }) : json({ ...project(), save: { source: 'x'.repeat(100000), db: null } }))
    vi.stubGlobal('fetch', send)
    const manager = new BackendProjects(store, 'https://backend.test', meta, secrets)
    await manager.claim('CODE', '')
    const conn = await manager.open('Server-Projekt 3', await store.open('Server-Projekt 3')); sessions.push(conn!)
    expect(meta.getItem(manager.key('Server-Projekt 3'))!.length).toBeLessThan(2000)
    await manager.logout(conn!)
    expect(await store.list()).toEqual([])
    expect(meta.getItem(manager.key('Server-Projekt 3'))).toBeNull()
    expect(secrets.getItem(manager.key('Server-Projekt 3'))).toBeNull()
  })
  describe('several devices and shared computers', () => {
    const setup = async () => {
      const meta = new TestStorage(), secrets = new TestStorage(), store = new MemoryStore()
      const send = vi.fn<typeof fetch>().mockImplementation(async path => String(path).endsWith('/claim') ? json({ token: 'token', project_id: 3 }) : json(project()))
      vi.stubGlobal('fetch', send)
      const manager = new BackendProjects(store, 'https://backend.test', meta, secrets)
      const { name } = await manager.claim('CODE', '')
      const conn = (await manager.open(name, await store.open(name)))!; sessions.push(conn)
      return { meta, secrets, store, send, manager, name, conn }
    }
    it('loads a newer server version silently when nothing is unsaved', async () => {
      const { send, conn } = await setup()
      expect(await conn.checkRemote()).toBe('same')
      send.mockResolvedValue(json({ ...project(), revision: 4 }))
      expect(await conn.checkRemote()).toBe('newer')
    })
    it('detects a conflict early, keeps the draft as its own project and takes the server version', async () => {
      const { send, conn, manager, store, name } = await setup()
      send.mockRejectedValue(new TypeError('offline'))
      await conn.workspace.fs.write('main.py', 'my draft')
      await conn.sync()
      send.mockImplementation(async () => json({ ...project(), revision: 4, save: { source: 'other device', db: null } }))
      expect(await conn.checkRemote()).toBe('conflict')
      expect(conn.status).toBe('conflict')
      const preview = await conflictPreview(conn)
      expect(preview.old['main.py']).toBe('other device')
      expect(preview.current['main.py']).toBe('my draft')
      const copy = await manager.takeServer(conn, preview.revision)
      expect(copy).toContain('Entwurf')
      expect(await (await store.open(copy)).fs.read('main.py')).toBe('my draft')
      const fresh = (await manager.open(name, await store.open(name)))!; sessions.push(fresh)
      expect(await fresh.workspace.fs.read('main.py')).toBe('other device')
      expect(fresh.dirty).toBe(false); expect(fresh.revision).toBe(4)
    })
    it('can keep the local draft: it is saved on top of the newer server revision', async () => {
      const { send, conn } = await setup()
      send.mockRejectedValue(new TypeError('offline'))
      await conn.workspace.fs.write('main.py', 'mine')
      await conn.sync()
      send.mockResolvedValue(json({ ...project(), revision: 4 }))
      await conn.checkRemote()
      send.mockImplementation(async (path, init) => String(path).endsWith('/save') ? json({ revision: 5 }) : json({ ...project(), revision: 4 }))
      await conn.keepLocal(4)
      expect(JSON.parse(String((send.mock.calls.filter(c => String(c[0]).endsWith('/save')).at(-1)?.[1] as RequestInit).body)).base_revision).toBe(4)
      expect(conn.dirty).toBe(false); expect(conn.revision).toBe(5)
    })
    it('does not replace a server revision newer than the comparison', async () => {
      const { send, conn, manager } = await setup()
      await conn.workspace.fs.write('main.py', 'mine')
      send.mockImplementation(async path => String(path).endsWith('/save') ? json({}, 409) : json({ ...project(), revision: 5 }))
      await conn.keepLocal(4)
      expect(JSON.parse(String(send.mock.calls.at(-1)?.[1]?.body)).base_revision).toBe(4)
      expect(conn.status).toBe('conflict')
      expect(conn.revision).toBe(1)
      await expect(manager.takeServer(conn, 4)).rejects.toThrow('Serverstand')
      expect(conn.dirty).toBe(true)
      expect(await conn.local.fs.read('main.py')).toBe('mine')
    })
    it('sweeps clean copies of an earlier browser session but never drafts or another tab\'s project', async () => {
      const { meta, secrets, store, manager, name, conn } = await setup()
      manager.touch(name)
      conn.dispose()
      const later = new BackendProjects(store, 'https://backend.test', meta, new TestStorage())
      expect(await later.sweep(Date.now())).toEqual([]) // seen seconds ago by another tab
      meta.setItem(`${later.key(name)}:seen`, String(Date.now() - 600_000))
      expect(await later.sweep()).toEqual([name])
      expect(await store.list()).toEqual([])
      const draft = new BackendProjects(store, 'https://backend.test', meta, secrets)
      const ws = await store.open('X'); await ws.fs.write('main.py', 'draft')
      meta.setItem(draft.key('X'), JSON.stringify({ id: 9, revision: 1, dirty: true, project: project() }))
      expect(await new BackendProjects(store, 'https://backend.test', meta, new TestStorage()).sweep(Date.now() + 1e9)).toEqual([])
      expect(await store.list()).toEqual(['X'])
    })
    it('copies a local project into a server project and lists only local candidates', async () => {
      const { send, conn, manager, store, name } = await setup()
      const local = await store.open('Mein Spiel')
      await local.fs.write('main.py', 'print("alt")'); await local.fs.write('classes/Crab.py', 'x=1')
      expect(await manager.importCandidates(name)).toEqual(['Mein Spiel'])
      send.mockResolvedValue(json({ revision: 2 }))
      await manager.importLocal(conn, 'Mein Spiel')
      expect(await conn.workspace.fs.read('classes/Crab.py')).toBe('x=1')
      expect(await conn.workspace.fs.read('main.py')).toBe('print("alt")')
      expect(conn.dirty).toBe(false)
      expect(await local.fs.read('main.py')).toBe('print("alt")')
    })
  })
})

describe('server history', () => {
  const at = (second: number, message = 'Speichern am heute') => ({ hash: `h${second}`, date: new Date(Date.UTC(2026, 0, 1, 10, 0, second)).toISOString(), message })
  it('shows one automatic version per minute, the oldest one and all other entries', () => {
    expect(thin([at(200), at(190), at(170, 'Wiederhergestellt: abc'), at(160), at(100), at(90), at(80)]).map(c => c.hash)).toEqual(['h200', 'h170', 'h100', 'h80'])
  })
  it('compares an old version with the files here, binary files included', async () => {
    const files = { 'main.py': encode(new TextEncoder().encode('old')), 'a.png': encode(new Uint8Array([1])) }
    const { conn, fs } = await connection(vi.fn<typeof fetch>().mockResolvedValue(json({ save: { source: 'old', db: null, files } })))
    await fs.write('a.png', new Uint8Array([2]))
    const { old, current } = await serverVersion(conn, 'abc1234', fs)
    expect(old['main.py']).toBe('old'); expect(current['main.py']).toBe('print(1)')
    expect(old['a.png']).not.toBe(current['a.png'])
  })
  it('restores on the revision known here', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json({ ok: true }))
    const { conn } = await connection(fetcher)
    await restoreVersion(conn, 'abc1234')
    expect(fetcher.mock.calls[0]?.[0]).toBe('https://backend.test/api/play/restore/abc1234?base_revision=1')
  })
})
