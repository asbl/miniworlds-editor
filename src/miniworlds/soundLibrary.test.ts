import { describe, expect, it } from 'vitest'
import { SOUNDS, soundWav } from './soundLibrary'

describe('sound library', () => {
  it('writes a valid PCM WAV for every sound', () => {
    for (const sound of SOUNDS) {
      const wav = soundWav(sound)
      const view = new DataView(wav.buffer, wav.byteOffset, wav.byteLength)
      const str = (at: number, n: number) => String.fromCharCode(...wav.subarray(at, at + n))
      expect(str(0, 4)).toBe('RIFF')
      expect(str(8, 4)).toBe('WAVE')
      expect(str(12, 4)).toBe('fmt ')
      expect(str(36, 4)).toBe('data')
      expect(view.getUint16(20, true)).toBe(1) // PCM
      expect(view.getUint16(22, true)).toBe(1) // mono
      expect(view.getUint32(24, true)).toBe(22050)
      expect(view.getUint16(34, true)).toBe(16)
      expect(view.getUint32(40, true)).toBe(wav.length - 44)
      expect(wav.length).toBeGreaterThan(44)
    }
  })

  it('is deterministic and silent-free enough to be audible', () => {
    const first = soundWav(SOUNDS[0]!)
    expect([...soundWav(SOUNDS[0]!)]).toEqual([...first])
    const view = new DataView(first.buffer, first.byteOffset + 44)
    expect(Math.max(...Array.from({ length: 200 }, (_, i) => Math.abs(view.getInt16(i * 2, true))))).toBeGreaterThan(100)
  })
})
