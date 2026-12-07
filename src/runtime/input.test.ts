import { describe, expect, it } from 'vitest'
import { attachInput } from './input'
import type { InputEvent } from './protocol'

/** The parts of a canvas `attachInput` touches; events are handed to the registered listener directly. */
function fakeCanvas() {
  const listeners = new Map<string, (event: unknown) => void>()
  const canvas = {
    width: 100,
    height: 100,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }),
    focus: () => {},
    setPointerCapture: () => {},
    addEventListener: (type: string, handler: (event: unknown) => void) => listeners.set(type, handler),
    removeEventListener: (type: string, handler: (event: unknown) => void) => {
      if (listeners.get(type) === handler) listeners.delete(type)
    },
  }
  const fire = (type: string, event: object) =>
    listeners.get(type)?.({ pointerId: 1, clientX: 10, clientY: 10, ...event })
  return { canvas: canvas as unknown as HTMLCanvasElement, fire, listeners }
}

const pointer = (button: number) => ({ button, buttons: 0 })

describe('attachInput pointercancel', () => {
  it('releases the button that was pressed, not the left one', () => {
    const { canvas, fire } = fakeCanvas()
    const sent: InputEvent[] = []
    attachInput(canvas, (event) => sent.push(event))

    fire('pointerdown', pointer(2)) // DOM button 2 is the right one, pygame button 3
    expect(sent).toEqual([{ kind: 'mousedown', x: 10, y: 10, button: 3 }])

    fire('pointercancel', pointer(0)) // a cancel event carries no button at all
    expect(sent).toEqual([
      { kind: 'mousedown', x: 10, y: 10, button: 3 },
      { kind: 'mouseup', x: 10, y: 10, button: 3 },
    ])
  })

  it('releases the left button of a cancelled touch gesture', () => {
    const { canvas, fire } = fakeCanvas()
    const sent: InputEvent[] = []
    attachInput(canvas, (event) => sent.push(event))

    fire('pointerdown', pointer(0))
    fire('pointercancel', pointer(0))
    expect(sent.map((event) => event.kind)).toEqual(['mousedown', 'mouseup'])
    expect(sent[1]).toMatchObject({ button: 1 })
  })

  it('sends nothing twice when a released button is cancelled afterwards', () => {
    const { canvas, fire } = fakeCanvas()
    const sent: InputEvent[] = []
    attachInput(canvas, (event) => sent.push(event))

    fire('pointerdown', pointer(0))
    fire('pointerup', pointer(0))
    fire('pointercancel', pointer(0))
    expect(sent.map((event) => event.kind)).toEqual(['mousedown', 'mouseup'])
  })

  it('stays quiet while the editor has the mouse', () => {
    const { canvas, fire } = fakeCanvas()
    const sent: InputEvent[] = []
    attachInput(canvas, (event) => sent.push(event), () => false)

    fire('pointerdown', pointer(0))
    fire('pointercancel', pointer(0))
    expect(sent).toEqual([])
  })

  it('drops the cancel listener with the others', () => {
    const { canvas, listeners } = fakeCanvas()
    const detach = attachInput(canvas, () => {})
    detach()
    expect([...listeners.keys()]).toEqual([])
  })
})
