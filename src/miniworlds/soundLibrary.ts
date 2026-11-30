/**
 * Small built-in sound library, synthesised at runtime (no audio files shipped, no licences to check).
 * The same bytes are written into the project (so a program works offline and can be shared) and played as a preview.
 */

export interface LibrarySound {
  id: string
  /** Seconds; also the length of the generated WAV. */
  duration: number
  sample(t: number): number
}

const RATE = 22050
const clamp = (v: number) => Math.max(-1, Math.min(1, v))
const tone = (t: number, hz: number) => Math.sin(2 * Math.PI * hz * t)
/** Deterministic noise (no Math.random): the same sound produces the same bytes every time. */
const noise = (t: number) => Math.sin(t * 127.1) * Math.sin(t * 311.7)

export const SOUNDS: LibrarySound[] = [
  { id: 'ping', duration: 0.45, sample: (t) => tone(t, 880) * Math.exp(-9 * t) },
  { id: 'coin', duration: 0.3, sample: (t) => (t < 0.12 ? tone(t, 988) : tone(t, 1319)) * Math.exp(-7 * t) * 0.8 },
  { id: 'jump', duration: 0.25, sample: (t) => tone(t, 320 + 1900 * t) * Math.exp(-6 * t) * 0.7 },
  { id: 'pop', duration: 0.18, sample: (t) => tone(t, 700 - 2400 * t) * Math.exp(-18 * t) * 0.9 },
  { id: 'hit', duration: 0.22, sample: (t) => noise(t) * Math.exp(-15 * t) * 0.7 },
  { id: 'step', duration: 0.1, sample: (t) => noise(t) * Math.exp(-40 * t) * 0.5 },
  {
    id: 'success',
    duration: 0.6,
    sample: (t) => tone(t, [523, 659, 784][Math.min(2, Math.floor(t / 0.2))] ?? 523) * Math.exp(-2.5 * (t % 0.2)) * 0.6,
  },
  {
    id: 'alarm',
    duration: 0.8,
    sample: (t) => tone(t, Math.floor(t / 0.2) % 2 ? 660 : 440) * 0.5,
  },
]

/** 16-bit mono PCM WAV, the format pygame.mixer and Web Audio both read. */
export function soundWav(sound: LibrarySound, rate = RATE): Uint8Array {
  const count = Math.floor(sound.duration * rate)
  const bytes = new ArrayBuffer(44 + count * 2)
  const view = new DataView(bytes)
  const text = (at: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(at + i, value.charCodeAt(i))
  }
  text(0, 'RIFF')
  view.setUint32(4, 36 + count * 2, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true) // chunk size
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 2, true)
  view.setUint16(32, 2, true)
  view.setUint16(34, 16, true)
  text(36, 'data')
  view.setUint32(40, count * 2, true)
  for (let i = 0; i < count; i++) view.setInt16(44 + i * 2, Math.round(clamp(sound.sample(i / rate)) * 32767), true)
  return new Uint8Array(bytes)
}

/** Preview in the page (a click on the menu item is a user gesture, so autoplay policy is satisfied). */
export async function playSound(bytes: Uint8Array): Promise<void> {
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  const ctx = new Ctor()
  try {
    const buffer = await ctx.decodeAudioData(bytes.slice(0).buffer as ArrayBuffer)
    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.connect(ctx.destination)
    source.start()
    await new Promise<void>((ok) => {
      source.onended = () => ok()
      setTimeout(ok, (soundDuration(buffer.duration) + 0.2) * 1000) // don't hang if onended never fires
    })
  } finally {
    void ctx.close()
  }
}

const soundDuration = (seconds: number) => Math.min(5, seconds)
