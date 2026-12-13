import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { t } from '../i18n'
import { BOOT_TIMEOUT_MS, HEARTBEAT_MS, INSTALL_TIMEOUT_MS, RPC_TIMEOUT_MS } from './config'
import type { FromWorker, ToWorker } from './protocol'
import { Runner, type CanvasLike, type WorkerLike } from './runner'

class FakeWorker implements WorkerLike {
  sent: ToWorker[] = []
  terminated = false
  onmessage: WorkerLike['onmessage'] = null
  onerror: WorkerLike['onerror'] = null
  onmessageerror: WorkerLike['onmessageerror'] = null
  postMessage(message: ToWorker) {
    this.sent.push(message)
  }
  terminate() {
    this.terminated = true
  }
  emit(message: FromWorker) {
    this.onmessage?.({ data: message })
  }
  last<T extends ToWorker['type']>(type: T) {
    return this.sent.filter((m) => m.type === type).at(-1) as Extract<ToWorker, { type: T }>
  }
  /** Answers an install request the way the worker does: with the id of the request it belongs to. */
  installed(ok: boolean, error?: string) {
    const sent = this.last('install')
    this.emit({ type: 'installed', id: sent.id, requirement: sent.requirement, ok, error })
  }
}

const tick = () => Promise.resolve().then(() => Promise.resolve())

function setup(extra: Partial<ConstructorParameters<typeof Runner<CanvasLike>>[0]> = {}) {
  const workers: FakeWorker[] = []
  let canvases = 0
  const runner = new Runner<CanvasLike>({
    pyodideBase: 'https://example.test/pyodide/',
    createWorker: () => {
      const w = new FakeWorker()
      workers.push(w)
      return w
    },
    createCanvas: () => (canvases++, { transferControlToOffscreen: () => ({}) as OffscreenCanvas }),
    ...extra,
  })
  return { runner, workers, canvasCount: () => canvases }
}

const config = { miniworlds: '4.4.0.16', packages: [] as string[] }
const bootReady = async (runner: Runner<CanvasLike>, workers: FakeWorker[], cfg = config) => {
  const p = runner.ensureBooted(cfg)
  workers.at(-1)?.emit({ type: 'ready', version: cfg.miniworlds ?? '9.9.9' })
  await p
}

describe('Runner', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('boots once for the same configuration and reuses the worker', async () => {
    const { runner, workers } = setup()
    const first = runner.ensureBooted(config)
    expect(runner.state.phase).toBe('booting')
    expect(workers[0]?.last('boot')).toMatchObject({ miniworlds: '4.4.0.16', packages: [], pyodideBase: 'https://example.test/pyodide/' })
    workers[0]?.emit({ type: 'progress', step: 'miniworlds' })
    expect(runner.state.bootStep).toBe('miniworlds')
    workers[0]?.emit({ type: 'ready', version: '4.4.0.16' })
    await first
    expect(runner.state).toMatchObject({ phase: 'ready', version: '4.4.0.16' })
    await runner.ensureBooted({ ...config, packages: [] })
    expect(workers).toHaveLength(1)
  })

  it('restarts the worker and uses a fresh canvas when the configuration changes', async () => {
    const { runner, workers, canvasCount } = setup()
    await bootReady(runner, workers)
    const gen = runner.state.canvasGeneration
    const second = runner.ensureBooted({ ...config, packages: ['requests'] })
    expect(workers[0]?.terminated).toBe(true)
    expect(workers).toHaveLength(2)
    expect(workers[1]?.last('boot').packages).toEqual(['requests'])
    expect(canvasCount()).toBe(3) // initial placeholder + one per worker
    expect(runner.state.canvasGeneration).toBeGreaterThan(gen)
    workers[1]?.emit({ type: 'ready', version: '4.4.0.16' })
    await second
  })

  it('runs a program, collects output and reports a crash', async () => {
    const { runner, workers } = setup()
    await bootReady(runner, workers)
    const result = runner.run({ 'main.py': new TextEncoder().encode('print(1)') }, 'main.py', config)
    await tick()
    expect(runner.state.phase).toBe('running')
    const run = workers[0]?.last('run')
    expect(run?.entry).toBe('main.py')
    expect(Object.keys(run?.files ?? {})).toEqual(['main.py'])
    workers[0]?.emit({ type: 'out', stream: 'stdout', text: 'hello' })
    workers[0]?.emit({ type: 'exit', error: 'Traceback…\nValueError: x', changed: { 'a.json': new ArrayBuffer(2) }, deleted: ['old.txt'] })
    const r = await result
    expect(r.error).toContain('ValueError')
    expect(r.stopped).toBe(false)
    expect(Object.keys(r.changed)).toEqual(['a.json'])
    expect(r.deleted).toEqual(['old.txt'])
    expect(runner.state.phase).toBe('ready')
    const texts = runner.state.lines.map((l) => `${l.kind}:${l.text}`)
    expect(texts).toContain('stdout:hello')
    expect(texts.some((t) => t.startsWith('stderr:Traceback'))).toBe(true)
  })

  it('counts a line the program repeats instead of flooding the console', async () => {
    const { runner, workers } = setup()
    await bootReady(runner, workers)
    const result = runner.run({ 'main.py': new TextEncoder().encode('x') }, 'main.py', config)
    await tick()
    for (let i = 0; i < 5; i++) workers[0]?.emit({ type: 'out', stream: 'stdout', text: 'Fehler!' })
    workers[0]?.emit({ type: 'out', stream: 'stdout', text: 'anders' })
    workers[0]?.emit({ type: 'out', stream: 'stderr', text: 'Fehler!' }) // anderer kind zählt nicht dazu
    workers[0]?.emit({ type: 'exit', error: null, changed: {}, deleted: [] })
    await result
    const lines = runner.state.lines
    expect(lines.filter((l) => l.kind === 'stdout')).toHaveLength(2) // „Fehler!“ einmal gezählt + „anders“
    expect(lines.find((l) => l.kind === 'stdout' && l.text === 'Fehler!')?.count).toBe(5)
    expect(lines.find((l) => l.kind === 'stderr')?.count).toBeUndefined()
  })

  it('does not consume the caller\'s byte arrays when sending files', async () => {
    const { runner, workers } = setup()
    await bootReady(runner, workers)
    const bytes = new Uint8Array([1, 2, 3])
    void runner.run({ 'x.bin': bytes }, 'x.bin', config)
    await tick()
    expect(bytes.byteLength).toBe(3)
  })

  it('stop answers via the worker', async () => {
    const { runner, workers } = setup()
    await bootReady(runner, workers)
    const result = runner.run({}, 'main.py', config)
    await tick()
    const stopping = runner.stop()
    expect(runner.state.phase).toBe('stopping')
    expect(workers[0]?.sent.at(-1)).toEqual({ type: 'stop' })
    workers[0]?.emit({ type: 'stopped', changed: {}, deleted: [] })
    await stopping
    expect((await result).stopped).toBe(true)
    expect(runner.state.phase).toBe('ready')
    expect(workers[0]?.terminated).toBe(false)
  })

  it('does not report a stop as a finished run when the tasks end first', async () => {
    const { runner, workers } = setup()
    await bootReady(runner, workers)
    const result = runner.run({}, 'main.py', config)
    await tick()
    const stopping = runner.stop()
    // stopping cancels the program's tasks: Python reports their end as `exit`, before the worker confirms the stop
    workers[0]?.emit({ type: 'exit', error: null, changed: { 'from-exit.txt': new ArrayBuffer(1) }, deleted: [] })
    await tick()
    expect(runner.state.phase).toBe('stopping')
    expect(runner.state.lines.some((line) => line.text === t('run.finished'))).toBe(false)
    workers[0]?.emit({ type: 'stopped', changed: { 'from-stop.txt': new ArrayBuffer(1) }, deleted: [] })
    await stopping
    const done = await result
    expect(done.stopped).toBe(true)
    expect(Object.keys(done.changed ?? {})).toEqual(['from-stop.txt'])
    expect(runner.state.lines.some((line) => line.text === t('run.stopped'))).toBe(true)
  })

  it('terminates a worker that does not answer stop (endless loop)', async () => {
    const { runner, workers } = setup()
    await bootReady(runner, workers)
    const result = runner.run({}, 'main.py', config)
    await tick()
    const stopping = runner.stop()
    await vi.advanceTimersByTimeAsync(2000)
    await stopping
    expect((await result).stopped).toBe(true)
    expect(workers[0]?.terminated).toBe(true)
    expect(runner.state.phase).toBe('idle')
    expect(runner.state.lines.some((l) => l.kind === 'stderr')).toBe(true)
    // the next run boots a new worker
    void runner.run({}, 'main.py', config)
    expect(workers).toHaveLength(2)
  })

  it('a second stop() while stopping resolves too', async () => {
    const { runner, workers } = setup()
    await bootReady(runner, workers)
    void runner.run({}, 'main.py', config)
    await tick()
    const a = runner.stop()
    const b = runner.stop()
    workers[0]?.emit({ type: 'stopped', changed: {}, deleted: [] })
    await Promise.all([a, b])
  })

  it('reports boot errors and returns to idle', async () => {
    const { runner, workers } = setup()
    const boot = runner.ensureBooted(config)
    workers[0]?.emit({ type: 'boot-error', text: 'AbortError: Failed to fetch' })
    await expect(boot).rejects.toThrow('AbortError')
    expect(runner.state.phase).toBe('idle')
    expect(workers[0]?.terminated).toBe(true)
    expect(runner.state.lines.at(-1)?.text).toContain('AbortError')
  })

  it('explains a boot that the security policy blocked', async () => {
    const { runner, workers } = setup()
    const boot = runner.ensureBooted(config)
    workers[0]?.emit({ type: 'boot-error', text: 'ImportError: dynamic module does not define module export function (PyInit_base)', hint: 'blocked' })
    await expect(boot).rejects.toThrow()
    expect(runner.state.lines.some((line) => line.text.includes('Strg+Umschalt+R') || line.text.includes('Ctrl+Shift+R'))).toBe(true)
  })

  it('cancelling during boot terminates the worker', async () => {
    const { runner, workers } = setup()
    const boot = runner.ensureBooted(config)
    await runner.stop()
    await expect(boot).rejects.toThrow()
    expect(workers[0]?.terminated).toBe(true)
    expect(runner.state.phase).toBe('idle')
  })

  it('a crashing worker ends the run and resets', async () => {
    const { runner, workers } = setup()
    await bootReady(runner, workers)
    const result = runner.run({}, 'main.py', config)
    await tick()
    workers[0]?.onerror?.({ message: 'out of memory' })
    expect((await result).stopped).toBe(true)
    expect(runner.state.phase).toBe('idle')
    expect(runner.state.lines.at(-1)?.text).toContain('out of memory')
  })

  it('ignores messages of a worker that was already replaced', async () => {
    const { runner, workers } = setup()
    await bootReady(runner, workers)
    const old = workers[0] as FakeWorker
    const next = runner.ensureBooted({ ...config, miniworlds: '4.3.0.1' })
    old.emit({ type: 'out', stream: 'stdout', text: 'ghost' })
    workers[1]?.emit({ type: 'ready', version: '4.3.0.1' })
    await next
    expect(runner.state.lines.some((l) => l.text === 'ghost')).toBe(false)
  })

  it('installs a package through the worker', async () => {
    const { runner, workers } = setup()
    await bootReady(runner, workers)
    const result = runner.install('requests', config)
    await tick()
    expect(workers[0]?.last('install')).toEqual({ type: 'install', id: 1, requirement: 'requests' })
    workers[0]?.installed(false, 'no wheel')
    expect(await result).toEqual({ ok: false, error: 'no wheel' })
  })

  it('two installs of the same requirement wait for their own answer', async () => {
    const { runner, workers } = setup()
    await bootReady(runner, workers)
    const first = runner.install('requests', config)
    await tick()
    const second = runner.install('requests', config)
    await tick()
    const [a, b] = workers[0]?.sent.filter((m) => m.type === 'install') ?? []
    expect(a?.id).not.toBe(b?.id)
    // the second answer must not resolve the first request, and its own timer must not kill the worker
    workers[0]?.emit({ type: 'installed', id: b?.id as number, requirement: 'requests', ok: true })
    expect(await second).toEqual({ ok: true })
    workers[0]?.emit({ type: 'installed', id: a?.id as number, requirement: 'requests', ok: false, error: 'no wheel' })
    expect(await first).toEqual({ ok: false, error: 'no wheel' })
    expect(workers[0]?.terminated).toBe(false)
  })

  it('an installed package does not force a restart when it is added to the project', async () => {
    const { runner, workers } = setup()
    await bootReady(runner, workers)
    const installing = runner.install('requests', config)
    await tick()
    workers[0]?.installed(true)
    await installing
    expect(runner.isBootedFor({ ...config, packages: ['requests'] })).toBe(true)
    await runner.ensureBooted({ ...config, packages: ['requests'] })
    expect(workers).toHaveLength(1)
    // removing it again needs a clean interpreter
    void runner.ensureBooted(config)
    expect(workers).toHaveLength(2)
  })

  it('a run while a program runs stops that program and starts the new one', async () => {
    const { runner, workers } = setup()
    await bootReady(runner, workers)
    const sent = () => workers[0]?.sent.filter((m) => m.type === 'run' || m.type === 'stop').map((m) => m.type) ?? []
    const first = runner.run({}, 'main.py', config)
    await vi.advanceTimersByTimeAsync(0)
    const second = runner.run({}, 'second.py', config)
    await vi.advanceTimersByTimeAsync(0)
    expect(sent()).toEqual(['run', 'stop']) // this is "reset": it must not wait for a world that never ends by itself
    workers[0]?.emit({ type: 'stopped', changed: {}, deleted: [] })
    await vi.advanceTimersByTimeAsync(0)
    expect((await first).stopped).toBe(true)
    expect(sent()).toEqual(['run', 'stop', 'run'])
    workers[0]?.emit({ type: 'exit', error: null, changed: {}, deleted: [] })
    expect((await second).stopped).toBe(false)
  })

  it('two runs started together do not take over each other\'s waiter', async () => {
    const { runner, workers } = setup()
    await bootReady(runner, workers)
    const first = runner.run({}, 'main.py', config)
    const second = runner.run({}, 'second.py', config)
    await vi.advanceTimersByTimeAsync(0)
    workers[0]?.emit({ type: 'stopped', changed: {}, deleted: [] })
    await vi.advanceTimersByTimeAsync(0)
    expect((await first).stopped).toBe(true)
    expect(workers[0]?.last('run').entry).toBe('second.py')
    workers[0]?.emit({ type: 'exit', error: null, changed: {}, deleted: [] })
    expect((await second).stopped).toBe(false)
  })

  it('starts a scenario run and reports readiness', async () => {
    const { runner, workers } = setup()
    await bootReady(runner, workers)
    void runner.run({}, 'main.py', config, { scenario: true })
    await tick()
    expect(workers[0]?.last('run').scenario).toBe(true)
    expect(runner.state).toMatchObject({ mode: 'scenario', scenarioReady: false })
    workers[0]?.emit({ type: 'scenario-ready' })
    expect(runner.state.scenarioReady).toBe(true)
    workers[0]?.emit({ type: 'exit', error: null, changed: {}, deleted: [] })
    expect(runner.state.scenarioReady).toBe(false)
  })

  it('tracks the first presented frame and distinguishes errors from console warnings', async () => {
    const { runner, workers } = setup()
    await bootReady(runner, workers)
    const first = runner.run({}, 'main.py', config)
    await tick()
    expect(runner.state.presented).toBe(false)
    workers[0]?.emit({ type: 'presented' })
    workers[0]?.emit({ type: 'out', stream: 'stderr', text: 'a warning' })
    expect(runner.state).toMatchObject({ presented: true, failed: false })
    workers[0]?.emit({ type: 'exit', error: null, changed: {}, deleted: [] })
    await first

    const second = runner.run({}, 'main.py', config)
    await tick()
    expect(runner.state.presented).toBe(false)
    workers[0]?.emit({ type: 'exit', error: 'Traceback', changed: {}, deleted: [] })
    await second
    expect(runner.state.failed).toBe(true)
  })

  it('follows the size of the program window and forwards trace batches', async () => {
    const { runner, workers } = setup()
    await bootReady(runner, workers)
    expect(runner.state.canvasSize).toEqual({ width: 400, height: 300 })
    workers[0]?.emit({ type: 'canvas-size', width: 600, height: 200 })
    expect(runner.state.canvasSize).toEqual({ width: 600, height: 200 })
    const seen: number[] = []
    const off = runner.subscribeTrace((batch) => seen.push(batch.calls.length))
    workers[0]?.emit({ type: 'trace', calls: [['a.py', 1, 'A', 'act', 3]], ignored: [] })
    off()
    workers[0]?.emit({ type: 'trace', calls: [], ignored: [] })
    expect(seen).toEqual([1])
  })

  it('answers rpc calls by id and fails pending ones when the worker goes away', async () => {
    const { runner, workers } = setup()
    await bootReady(runner, workers)
    const first = runner.rpc('scenario:act', 1)
    const second = runner.rpc('model', {})
    await tick()
    const sent = workers[0]?.sent.filter((m) => m.type === 'rpc') as Extract<ToWorker, { type: 'rpc' }>[]
    expect(sent.map((m) => m.name)).toEqual(['scenario:act', 'model'])
    workers[0]?.emit({ type: 'rpc-result', id: sent[1]?.id as number, reply: { ok: true, value: 'M' } })
    expect(await second).toEqual({ ok: true, value: 'M' })
    runner.restart()
    expect(await first).toMatchObject({ ok: false })
  })

  it('rpc without a worker is an error, not a hang', async () => {
    const { runner } = setup()
    expect(await runner.rpc('model', {})).toMatchObject({ ok: false })
  })

  it('forwards input only while a program runs', async () => {
    const { runner, workers } = setup()
    await bootReady(runner, workers)
    const e = { kind: 'keydown', key: 97, mod: 0, unicode: 'a' } as const
    runner.sendInput(e)
    expect(workers[0]?.sent.some((m) => m.type === 'input')).toBe(false)
    void runner.run({}, 'main.py', config)
    await tick()
    runner.sendInput(e)
    expect(workers[0]?.sent.at(-1)).toEqual({ type: 'input', event: e })
  })

  it('tells the user once-per-message that sound is silent', async () => {
    const { runner, workers } = setup()
    await bootReady(runner, workers)
    workers[0]?.emit({ type: 'notice', code: 'silent-audio' })
    expect(runner.state.lines.at(-1)).toMatchObject({ kind: 'system' })
    expect(runner.state.lines.at(-1)?.text).toMatch(/Sound|sound/)
  })

  it('notifies subscribers and caps the console', async () => {
    const { runner, workers } = setup()
    await bootReady(runner, workers)
    const seen = vi.fn()
    runner.subscribe(seen)
    for (let i = 0; i < 2100; i++) workers[0]?.emit({ type: 'out', stream: 'stdout', text: String(i) })
    expect(seen).toHaveBeenCalled()
    expect(runner.state.lines).toHaveLength(2000)
    expect(runner.state.lines.at(-1)?.text).toBe('2099')
  })

  describe('input()', () => {
    it('shows the request, sends the answer to the worker and echoes it', async () => {
      const { runner, workers } = setup()
      await bootReady(runner, workers)
      void runner.run({}, 'main.py', config)
      await tick()
      workers[0]!.emit({ type: 'input-request', id: 'a-1', prompt: 'Name: ', via: 'worker' })
      expect(runner.state.input).toEqual({ id: 'a-1', prompt: 'Name: ', via: 'worker' })
      runner.answerInput('Ada')
      expect(workers[0]!.last('input-reply')).toEqual({ type: 'input-reply', id: 'a-1', text: 'Ada' })
      expect(runner.state.input).toBeNull()
      expect(runner.state.lines.at(-1)).toMatchObject({ kind: 'input', text: 'Name: Ada' })
    })

    it('hands the line to the Service Worker when the worker blocks on it', async () => {
      const replies: unknown[][] = []
      const { runner, workers } = setup({ inputBase: 'https://example.test/__mw_stdin__/', replyToServiceWorker: (...a) => void replies.push(a) })
      await bootReady(runner, workers)
      void runner.run({}, 'main.py', config)
      await tick()
      workers[0]!.emit({ type: 'input-request', id: 'b-2', prompt: '', via: 'service-worker' })
      runner.answerInput('x')
      expect(replies).toEqual([['https://example.test/__mw_stdin__/', 'b-2', 'x']])
      expect(workers[0]!.sent.some((m) => m.type === 'input-reply')).toBe(false)
    })

    it('lets a waiting program go before it stops', async () => {
      const { runner, workers } = setup()
      await bootReady(runner, workers)
      void runner.run({}, 'main.py', config)
      await tick()
      workers[0]!.emit({ type: 'input-request', id: 'c-3', prompt: '?', via: 'worker' })
      void runner.stop()
      const types = workers[0]!.sent.map((m) => m.type)
      expect(types.indexOf('input-reply')).toBeLessThan(types.indexOf('stop'))
      expect(workers[0]!.last('input-reply').text).toBeNull()
      expect(runner.state.lines.some((l) => l.kind === 'input')).toBe(false)
    })

    it('forgets the request when the program ends', async () => {
      const { runner, workers } = setup()
      await bootReady(runner, workers)
      void runner.run({}, 'main.py', config)
      await tick()
      workers[0]!.emit({ type: 'input-request', id: 'd-4', prompt: '', via: 'worker' })
      workers[0]!.emit({ type: 'exit', error: null, changed: {}, deleted: [] })
      expect(runner.state.input).toBeNull()
    })
  })

  describe('timeouts and watchdog', () => {
    it('gives up on a boot that never reports ready', async () => {
      const { runner, workers } = setup()
      const boot = runner.ensureBooted(config)
      await vi.advanceTimersByTimeAsync(BOOT_TIMEOUT_MS + 100)
      await expect(boot).rejects.toThrow()
      expect(workers[0]?.terminated).toBe(true)
      expect(runner.state.phase).toBe('idle')
      expect(runner.state.lines.some((l) => l.kind === 'stderr')).toBe(true)
    })

    it('rpc answers with an error instead of waiting forever', async () => {
      const { runner, workers } = setup()
      await bootReady(runner, workers)
      const reply = runner.rpc('model', {})
      await vi.advanceTimersByTimeAsync(RPC_TIMEOUT_MS + 10)
      expect(await reply).toMatchObject({ ok: false })
      const sent = workers[0]?.sent.filter((m) => m.type === 'rpc') as Extract<ToWorker, { type: 'rpc' }>[]
      // a late reply must not find a waiter any more
      workers[0]?.emit({ type: 'rpc-result', id: sent[0]?.id as number, reply: { ok: true, value: 'late' } })
      expect(runner.state.phase).toBe('ready')
    })

    it('an install that never answers terminates the worker', async () => {
      const { runner, workers } = setup()
      await bootReady(runner, workers)
      const result = runner.install('requests', config)
      await vi.advanceTimersByTimeAsync(INSTALL_TIMEOUT_MS + 10)
      expect(await result).toMatchObject({ ok: false })
      expect(workers[0]?.terminated).toBe(true)
    })

    it('treats a message error as a crash', async () => {
      const { runner, workers } = setup()
      await bootReady(runner, workers)
      const result = runner.run({}, 'main.py', config)
      await tick()
      workers[0]?.onmessageerror?.({})
      expect((await result).stopped).toBe(true)
      expect(runner.state.failed).toBe(true)
      expect(workers[0]?.terminated).toBe(true)
    })

    it('restarts a worker that stops answering pings', async () => {
      const { runner, workers } = setup()
      await bootReady(runner, workers)
      await vi.advanceTimersByTimeAsync(HEARTBEAT_MS + RPC_TIMEOUT_MS + 10)
      expect(workers[0]?.terminated).toBe(true)
      expect(runner.state.phase).toBe('idle')
    })
  })
})
