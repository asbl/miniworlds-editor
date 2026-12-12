import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { useModalDialog } from './useModalDialog'
import { t, useLang } from '../i18n'
import { mimeOf } from '../miniworlds/imageLibrary'
import type { ImageSource } from '../miniworlds/provenance'
import { fpsToSpeed, speedToFps, type Costumes } from '../project/classCostumes'
import type { Fs } from '../workspace'
import { ImageDialog } from './ImageDialog'

interface Props {
  fs: Fs
  className: string
  initial: Costumes
  /** A picture was added from outside the project (library, upload, drawing): where it came from. */
  onSource: (path: string, source: ImageSource) => void
  onApply: (costumes: Costumes) => void
  onClose: () => void
}

const MAX_FPS = 30

/** "Costumes and animation": the pictures of an actor in order, a live preview, the speed; writes the code on OK. */
export function CostumeDialog({ fs, className, initial, onSource, onApply, onClose }: Props) {
  useLang()
  const ref = useModalDialog()
  const [frames, setFrames] = useState<string[]>(initial.frames)
  const [fps, setFps] = useState(initial.speed ? Math.min(MAX_FPS, speedToFps(initial.speed)) : 6)
  const [loop, setLoop] = useState(initial.loop)
  const [urls, setUrls] = useState<Record<string, string>>({})
  const thumbnails = useMemo(() => new Map<string, Promise<string | null>>(), [fs])
  const [shown, setShown] = useState(0)
  const [adding, setAdding] = useState<number | 'append' | null>(null)
  const applyButton = useRef<HTMLButtonElement>(null)
  const focusApply = useRef(false)

  useEffect(() => {
    let stale = false
    void Promise.all([...new Set(frames)].map(async (path) => {
      let thumbnail = thumbnails.get(path)
      if (!thumbnail) {
        thumbnail = fs.readBytes(path)
          .then((bytes) => URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeOf(path) })))
          .catch(() => null)
        thumbnails.set(path, thumbnail)
      }
      const url = await thumbnail
      if (!url && thumbnails.get(path) === thumbnail) thumbnails.delete(path)
      return [path, url] as const
    })).then((entries) => {
      if (!stale) {
        setUrls(Object.fromEntries(entries.filter((entry): entry is readonly [string, string] => entry[1] !== null)))
      }
    })
    return () => {
      stale = true
    }
  }, [frames, fs, thumbnails])
  useEffect(() => () => {
    for (const thumbnail of thumbnails.values()) {
      void thumbnail.then((url) => { if (url) URL.revokeObjectURL(url) })
    }
    thumbnails.clear()
  }, [thumbnails])

  useEffect(() => {
    if (adding === null && focusApply.current) {
      focusApply.current = false
      applyButton.current?.focus()
    }
  }, [adding])

  // the preview: one frame after the other, at the chosen speed
  useEffect(() => {
    if (frames.length < 2) return void setShown(0)
    const timer = setInterval(() => setShown((n) => (loop ? (n + 1) % frames.length : Math.min(n + 1, frames.length - 1))), 1000 / fps)
    return () => clearInterval(timer)
  }, [frames.length, fps, loop])

  const move = (i: number, by: number) =>
    setFrames((list) => {
      const j = i + by
      if (j < 0 || j >= list.length) return list
      const copy = [...list]
      ;[copy[i], copy[j]] = [copy[j] as string, copy[i] as string]
      return copy
    })
  const remove = (i: number) => setFrames((list) => list.filter((_, k) => k !== i))
  const current = frames[Math.min(shown, frames.length - 1)]

  return (
    <dialog ref={ref} class="dialog wide-dialog appearance-dialog" aria-labelledby="appearance-title" onCancel={(e) => (e.preventDefault(), onClose())}>
      <div class="dialog-body">
        <h2 id="appearance-title">{t('costume.title', { name: className })}</h2>
        {frames.length === 0 ? (
          <div class="costume-empty">
            <p class="muted">{t('costume.none')}</p>
            <button type="button" class="primary" onClick={() => setAdding('append')}>
              <span aria-hidden="true">＋</span> {t('costume.add')}
            </button>
          </div>
        ) : <div class="costume-main">
          <figure class="costume-preview">
            <div class="costume-preview-stage">
              {current && urls[current] ? <img src={urls[current]} alt="" /> : <span class="muted" aria-hidden="true">?</span>}
            </div>
            <figcaption class="muted small">{t('costume.preview')}</figcaption>
          </figure>
          <div class="costume-sequence">
            <h3 class="muted small" id="costume-frames-title">{t(frames.length > 1 ? 'costume.frames' : 'costume.picture')}</h3>
            <ol class="costume-strip" aria-labelledby="costume-frames-title">
              {frames.map((path, i) => (
                <li key={`${path}-${i}`} class={i === Math.min(shown, frames.length - 1) && frames.length > 1 ? 'costume-frame current' : 'costume-frame'}>
                  <button type="button" class="costume-change" title={path} aria-label={t('costume.change', { n: i + 1 })} onClick={() => setAdding(i)}>
                    {urls[path] ? <img src={urls[path]} alt="" /> : <span class="missing">?</span>}
                    <span>{t('costume.replace')}</span>
                  </button>
                  {frames.length > 1 && <span class="small muted">{i + 1}</span>}
                  <span class="costume-actions">
                    {frames.length > 1 && <>
                      <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label={t('costume.earlier')} title={t('costume.earlier')}>
                        ◀
                      </button>
                      <button type="button" disabled={i === frames.length - 1} onClick={() => move(i, 1)} aria-label={t('costume.later')} title={t('costume.later')}>
                        ▶
                      </button>
                    </>}
                    <button type="button" onClick={() => remove(i)} aria-label={t('costume.remove')} title={t('costume.remove')}>
                      ✕
                    </button>
                  </span>
                </li>
              ))}
              <li class="costume-add">
                <button type="button" onClick={() => setAdding('append')}>
                  <span aria-hidden="true">＋</span> {t('costume.add')}
                </button>
              </li>
            </ol>
          </div>
        </div>}
        {frames.length > 1 && <div class="costume-options">
          <label class="costume-speed">
            <span>{t('costume.speed')}</span>
            <input type="range" min={1} max={MAX_FPS} value={fps} disabled={frames.length < 2} onInput={(e) => setFps(Number(e.currentTarget.value))} aria-valuetext={t('costume.fps', { n: fps })} />
            <output>{t('costume.fps', { n: fps })}</output>
          </label>
          <label class="inline">
            <input type="checkbox" checked={loop} disabled={frames.length < 2} onChange={(e) => setLoop(e.currentTarget.checked)} />
            <span>{t('costume.loop')}</span>
          </label>
        </div>}
        {frames.length > 1 && <p class="muted small">{t('costume.sameSize')}</p>}
        <div class="dialog-buttons">
          <button type="button" onClick={onClose}>
            {t('dialog.cancel')}
          </button>
          <button ref={applyButton} type="button" class="primary" disabled={frames.length === 0} onClick={() => onApply({ frames, speed: frames.length > 1 ? fpsToSpeed(fps) : null, loop })}>
            {t(frames.length > 1 ? 'costume.applyAnimation' : 'costume.applyImage')}
          </button>
        </div>
      </div>
      {adding !== null && (
        <ImageDialog
          fs={fs}
          className={className}
          current={typeof adding === 'number' ? frames[adding] ?? null : null}
          onChoose={(path, source) => {
            if (source?.source === 'drawn') {
              const previous = thumbnails.get(path)
              thumbnails.delete(path)
              if (previous) void previous.then((url) => { if (url) URL.revokeObjectURL(url) })
            }
            if (frames.length === 0) focusApply.current = true
            setAdding(null)
            if (source) onSource(path, source)
            setFrames((list) => adding === 'append' ? [...list, path] : list.map((old, i) => i === adding ? path : old))
          }}
          onClose={() => setAdding(null)}
        />
      )}
    </dialog>
  )
}
