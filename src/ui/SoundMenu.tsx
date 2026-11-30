import { t, useLang, type MessageKey } from '../i18n'
import { playSound, SOUNDS, soundWav } from '../miniworlds/soundLibrary'
import type { Fs } from '../workspace'
import { Menu, type MenuItem } from './Menu'

/** A menu beside "Baustein": adds a free, self-made sound to the project and a line of code at the cursor. */
export function SoundMenu({ fs, onInsert }: { fs: Fs; onInsert: (code: string) => void }) {
  useLang()
  const items: MenuItem[] = SOUNDS.map((sound) => {
    const name = t(`sound.${sound.id}` as MessageKey)
    return {
      label: name,
      title: `${t('sounds.title')} · ${sound.duration} s`,
      help: {
        label: t('sounds.preview', { name }),
        // A preview must never leave an unhandled rejection (e.g. no audio device in a classroom).
        onSelect: () => void playSound(soundWav(sound)).catch((error) => console.warn('Sound preview failed', error)),
      },
      onSelect: () => {
        void (async () => {
          const path = `sounds/${sound.id}.wav`
          if (!(await fs.exists(path))) await fs.write(path, soundWav(sound))
          onInsert(`import pygame\npygame.mixer.Sound("${path}").play()\n`)
        })().catch((error) => console.warn('Sound could not be added', error))
      },
    }
  })
  return <Menu label={`＋ ${t('sounds.button')} ▾`} title={t('sounds.title')} items={items} align="right" />
}
