import { describe, expect, it } from 'vitest'
import type { ConsoleLine, Phase } from '../runtime/runner'
import type { RunOutcome, ProgramApi } from '../ui/useProgram'
import type { Outgoing } from './protocol'
import { RunReporter, type ObservingRunner } from './run'

type State = { lines: ConsoleLine[]; phase: Phase }

class FakeRunner implements ObservingRunner {
  state: State = { lines: [], phase: 'idle' }
  private listeners = new Set<() => void>()
  subscribe(listener: () => void) {
    this.listeners.add(listener)
    return () => void this.listeners.delete(listener)
  }
  set(patch: Partial<State>) {
    this.state = { ...this.state, ...patch }
    this.listeners.forEach((listener) => listener())
  }
  log(text: string, kind: ConsoleLine['kind'] = 'stdout') {
    this.set({ lines: [...this.state.lines, { id: (this.state.lines.at(-1)?.id ?? 0) + 1, kind, text }] })
  }
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

/** A run the test ends by hand, like a program that keeps running until it is stopped. */
function controllable(runner: FakeRunner) {
  let finish: (outcome: RunOutcome) => void = () => {}
  const handle: ProgramApi = {
    run: () => {
      runner.set({ phase: 'running' })
      return new Promise<RunOutcome>((resolve) => (finish = resolve))
    },
    stop: async () => {
      runner.set({ phase: 'stopping' })
      finish({ status: 'stopped' })
      runner.set({ phase: 'ready' })
    },
  }
  return { handle, finish: (outcome: RunOutcome) => finish(outcome) }
}

describe('RunReporter', () => {
  it('forwards only the console lines that are new, one message per turn', async () => {
    const runner = new FakeRunner()
    const sent: Outgoing[] = []
    runner.log('vorher') // before the page asked: not resent
    new RunReporter(runner, (m) => sent.push(m), () => null).watch()
    runner.log('hallo')
    runner.log('fehler', 'stderr')
    await tick()
    expect(sent).toEqual([
      { type: 'console', lines: [{ kind: 'stdout', text: 'hallo' }, { kind: 'stderr', text: 'fehler' }] },
    ])
  })

  it('sends the repeat count of a line the program printed over and over', async () => {
    const runner = new FakeRunner()
    const sent: Outgoing[] = []
    new RunReporter(runner, (m) => sent.push(m), () => null).watch()
    runner.set({ lines: [{ id: 1, kind: 'stderr', text: 'Fehler!', count: 7 }] })
    await tick()
    expect(sent).toEqual([{ type: 'console', lines: [{ kind: 'stderr', text: 'Fehler!', repeat: 7 }] }])
  })

  it('splits a burst so a long program cannot build one huge message', async () => {
    const runner = new FakeRunner()
    const sent: Outgoing[] = []
    new RunReporter(runner, (m) => sent.push(m), () => null).watch()
    for (let i = 0; i < 250; i++) runner.log(`zeile ${i}`)
    await tick()
    const batches = sent.filter((m): m is Extract<Outgoing, { type: 'console' }> => m.type === 'console')
    expect(batches.map((b) => b.lines.length)).toEqual([200, 50])
    expect(batches[1]?.lines[0]?.text).toBe('zeile 200')
  })

  it('reports a run once it really runs, with how it ended', async () => {
    const runner = new FakeRunner()
    const sent: Outgoing[] = []
    const { handle, finish } = controllable(runner)
    const reporter = new RunReporter(runner, (m) => sent.push(m), () => handle)
    reporter.watch()
    const running = reporter.run('r1')
    await tick()
    expect(sent).toEqual([{ type: 'run-started', id: 'r1' }])
    finish({ status: 'ok' })
    await running
    expect(sent.at(-1)).toMatchObject({ type: 'run-finished', id: 'r1', status: 'ok', ms: expect.any(Number) })
    expect(sent.at(-1)).not.toHaveProperty('error')
  })

  it('sends no run-started when nothing can run, and says why', async () => {
    const runner = new FakeRunner()
    const sent: Outgoing[] = []
    const handle: ProgramApi = { run: async () => ({ status: 'notstarted', error: 'Keine Startdatei.' }), stop: async () => {} }
    await new RunReporter(runner, (m) => sent.push(m), () => handle).run('r2')
    expect(sent).toEqual([{ type: 'run-finished', id: 'r2', status: 'notstarted', ms: expect.any(Number), error: 'Keine Startdatei.' }])
  })

  it('gives a reason for notstarted even when the editor had none', async () => {
    const runner = new FakeRunner()
    const sent: Outgoing[] = []
    const handle: ProgramApi = { run: async () => ({ status: 'notstarted' }), stop: async () => {} }
    await new RunReporter(runner, (m) => sent.push(m), () => handle).run('r2b')
    expect(sent).toEqual([{ type: 'run-finished', id: 'r2b', status: 'notstarted', ms: expect.any(Number), error: expect.stringContaining('did not start') }])
  })

  it('refuses a second run while one is going, and a run without a project', async () => {
    const runner = new FakeRunner()
    const sent: Outgoing[] = []
    const ready = new RunReporter(runner, (m) => sent.push(m), () => null)
    await ready.run('r3')
    expect(sent).toEqual([{ type: 'error', id: 'r3', message: 'run: the editor is not ready' }])

    const { handle, finish } = controllable(runner)
    sent.length = 0
    const reporter = new RunReporter(runner, (m) => sent.push(m), () => handle)
    const first = reporter.run('a')
    await tick()
    await reporter.run('b')
    expect(sent).toContainEqual({ type: 'error', id: 'b', message: 'run: a program is already running' })
    expect(sent.filter((m) => m.type === 'run-started')).toHaveLength(1)
    finish({ status: 'ok' })
    await first
  })

  it('stops through the editor, and the run it belongs to ends as stopped', async () => {
    const runner = new FakeRunner()
    const sent: Outgoing[] = []
    const { handle } = controllable(runner)
    const reporter = new RunReporter(runner, (m) => sent.push(m), () => handle)
    const running = reporter.run('s1')
    await tick()
    await reporter.stop('s1')
    await running
    expect(sent.at(-1)).toMatchObject({ type: 'run-finished', id: 's1', status: 'stopped' })
  })

  it('keeps a traceback short and survives a handle that throws', async () => {
    const runner = new FakeRunner()
    const sent: Outgoing[] = []
    const long: ProgramApi = { run: async () => ({ status: 'error', error: 'x'.repeat(5000) }), stop: async () => {} }
    await new RunReporter(runner, (m) => sent.push(m), () => long).run('e1')
    const clipped = sent.at(-1) as Extract<Outgoing, { type: 'run-finished' }>
    expect(clipped.error).toHaveLength(4001)
    expect(clipped.error?.endsWith('…')).toBe(true)

    const broken: ProgramApi = { run: async () => Promise.reject(new Error('boom')), stop: async () => {} }
    await new RunReporter(runner, (m) => sent.push(m), () => broken).run('e2')
    expect(sent.at(-1)).toMatchObject({ type: 'run-finished', id: 'e2', status: 'error', error: 'boom' })
  })

  it('ignores a stop without a project instead of throwing', async () => {
    const sent: Outgoing[] = []
    await new RunReporter(new FakeRunner(), (m) => sent.push(m), () => null).stop('x')
    expect(sent).toEqual([{ type: 'error', id: 'x', message: 'stop: the editor is not ready' }])
  })
})
