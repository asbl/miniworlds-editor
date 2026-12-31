import { describe, expect, it } from 'vitest'
import { MemoryFs } from '../workspace'
import { collectTaskProgress, isTaskMetaPath } from './tasks'

describe('embed task progress', () => {
  it('collects task texts, persisted completion and whether a check exists', async () => {
    const fs = new MemoryFs()
    await fs.write(
      'miniworlds.json',
      JSON.stringify({
        journal: [],
        tasks: ['Krabbe bewegen', 'Wurm fressen', 'Freiwillig'],
        tasksDone: { '0': true, '1': false, '2': true },
        checks: [null, { type: 'output', contains: 'mjam' }, null],
      }),
    )
    expect(await collectTaskProgress(fs)).toEqual([
      { index: 0, text: 'Krabbe bewegen', done: true, hasCheck: false },
      { index: 1, text: 'Wurm fressen', done: false, hasCheck: true },
      { index: 2, text: 'Freiwillig', done: true, hasCheck: false },
    ])
  })

  it('reads the legacy file and tolerates missing or damaged projects', async () => {
    const fs = new MemoryFs()
    expect(await collectTaskProgress(fs)).toEqual([])
    await fs.write('greenfoot.json', JSON.stringify({ tasks: ['Alt'], tasksDone: { '0': true } }))
    expect(await collectTaskProgress(fs)).toEqual([{ index: 0, text: 'Alt', done: true, hasCheck: false }])
    await fs.write('miniworlds.json', 'kein json')
    expect(await collectTaskProgress(fs)).toEqual([])
  })

  it('knows which paths can change task progress', () => {
    expect(isTaskMetaPath('miniworlds.json')).toBe(true)
    expect(isTaskMetaPath('greenfoot.json')).toBe(true)
    expect(isTaskMetaPath('classes/app.py')).toBe(false)
  })
})
