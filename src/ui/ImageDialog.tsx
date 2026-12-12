import { useEffect, useId, useMemo, useRef, useState } from 'preact/hooks'
import { useModalDialog } from './useModalDialog'
import { CATEGORIES, LIBRARY, libraryBytes, libraryDataUrl, mimeOf, type LibraryCategory } from '../miniworlds/imageLibrary'
import type { ImageSource } from '../miniworlds/provenance'
import { t, useLang, type MessageKey } from '../i18n'
import { isImagePath } from '../project/search'
import { uniquePath, type Fs } from '../workspace'
import { openDialog } from './dialogs'
import { PixelEditor, gridFromPng } from './PixelEditor'
import type { PixelGrid } from './pixelGrid'

interface Props {
  fs: Fs
  className: string
  /** A world gets a background (the backgrounds tab comes first), an actor a picture. */
  mode?: 'actor' | 'world'
  current: string | null
  /** The user picked (or added) an image of the project; `source` is where a new image came from (undefined: it was there already). */
  onChoose: (path: string, source?: ImageSource) => void
  onClose: () => void
}

const NOTICE_KEY = 'miniworlds-editor.uploadNotice'
const imageName = (path: string) => path.replace(/^images\//, '')
async function saveNewImage(fs: Fs, name: string, bytes: () => Promise<Uint8Array>, library = false): Promise<string> {
  const write = async (target: Fs) => {
    const path = library ? name : await uniquePath(target, name)
    if (library && await target.exists(path) && (await target.readBytes(path)).byteLength > 0) return path
    try {
      await target.write(path, await bytes())
    } catch (error) {
      // OPFS may leave an empty file after a failed first write.
      if ((await target.readBytes(path).catch(() => null))?.byteLength === 0) await target.remove(path).catch(() => {})
      throw error
    }
    return path
  }
  return fs.exclusive ? fs.exclusive(write) : write(fs)
}

const noticeSeen = () => {
  try {
    return localStorage.getItem(NOTICE_KEY) === '1'
  } catch {
    return false
  }
}

/** "Set image …": pick from the project, from the built-in library, or upload. New images go to images/. */
export function ImageDialog({ fs, className, mode = 'actor', current, onChoose, onClose }: Props) {
  const lang = useLang()
  const ref = useModalDialog()
  const id = useId()
  const upload = useRef<HTMLInputElement>(null)
  const [mine, setMine] = useState<{ path: string; url: string | null }[] | null>(null)
  const [listFailed, setListFailed] = useState(false)
  const [sourceTab, setSourceTab] = useState<'library' | 'project'>('library')
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState<{ path: string; grid: PixelGrid } | null>(null)
  const [category, setCategory] = useState<LibraryCategory>(mode === 'world' ? 'backgrounds' : 'figures')
  const [drawing, setDrawing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<MessageKey | null>(null)
  const shown = useMemo(() => LIBRARY.filter((l) => l.category === category).map((item) => ({ item, url: libraryDataUrl(item) })), [category])
  const normalizedQuery = query.trim().toLocaleLowerCase(lang)
  const projectImages = mine?.filter(({ path }) => path.toLocaleLowerCase(lang).includes(normalizedQuery))
  const title = t(mode === 'world' ? 'image.titleWorld' : 'image.title', { name: className })

  useEffect(() => {
    const urls: string[] = []
    let stale = false
    setMine(null)
    setListFailed(false)
    void fs.list().then(async (entries) => {
      const out: { path: string; url: string | null }[] = []
      for (const { kind, path } of entries) {
        if (stale) return
        if (kind !== 'file' || !isImagePath(path)) continue
        try {
          const bytes = await fs.readBytes(path)
          if (stale) return
          const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mimeOf(path) }))
          urls.push(url)
          out.push({ path, url })
        } catch {
          out.push({ path, url: null })
        }
      }
      if (!stale) setMine(out.sort((a, b) => Number(b.path === current) - Number(a.path === current)))
    }).catch(() => {
      if (!stale) setListFailed(true)
    })
    return () => {
      stale = true
      urls.forEach((u) => URL.revokeObjectURL(u))
    }
  }, [fs, current])

  async function run(action: () => Promise<void>, failure: MessageKey = 'image.saveFailed') {
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      await action()
    } catch {
      setError(failure)
    } finally {
      setBusy(false)
    }
  }

  async function fromLibrary(id: string) {
    const item = LIBRARY.find((l) => l.id === id)
    if (!item) return
    const path = await saveNewImage(fs, `images/${id}.png`, () => libraryBytes(item), true)
    onChoose(path, { source: 'library', id })
  }

  async function fromFile(file: File) {
    const base = file.name.replace(/[^\w\-.]+/g, '_')
    const path = await saveNewImage(fs, `images/${base}`, async () => new Uint8Array(await file.arrayBuffer()))
    onChoose(path, { source: 'upload' })
  }

  /** Pictures from the internet are usually protected: say so once before the file picker opens. */
  async function askUpload() {
    if (!noticeSeen()) {
      const ok = await openDialog({ title: t('image.notice.title'), message: t('image.notice.body'), submit: 'dialog.ok' })
      if (!ok) return
      try {
        localStorage.setItem(NOTICE_KEY, '1')
      } catch {
        /* private mode: the notice just comes again */
      }
    }
    upload.current?.click()
  }

  return (
    <dialog ref={ref} class="dialog image-dialog" aria-labelledby={`${id}-title`} onCancel={(e) => (e.preventDefault(), !busy && onClose())}>
      <div class="image-dialog-layout">
        <header class="image-dialog-header">
          <h2 id={`${id}-title`}>{title}</h2>
          {current && <p class="image-current muted small">{t('image.current', { name: imageName(current) })}</p>}
          <div class="image-actions">
            <button type="button" class="primary" disabled={busy} onClick={() => void askUpload()}>
              <span aria-hidden="true">↑</span> {t('image.upload')}
            </button>
            <button type="button" disabled={busy} onClick={() => {
              setError(null)
              setDrawing(true)
            }}>
              <span aria-hidden="true">✎</span> {t('image.draw')}
            </button>
            <input ref={upload} type="file" accept="image/*" hidden onChange={(e) => {
              const file = e.currentTarget.files?.[0]
              e.currentTarget.value = ''
              if (file) void run(() => fromFile(file))
            }} />
          </div>
        </header>
        <div class="image-sources" role="group" aria-label={t('image.sources')}>
          <button type="button" aria-pressed={sourceTab === 'library'} onClick={() => setSourceTab('library')}>{t('image.library')}</button>
          <button type="button" aria-pressed={sourceTab === 'project'} onClick={() => setSourceTab('project')}>
            {t('image.inProject')}{mine && <span class="image-count">{mine.length}</span>}
          </button>
        </div>
        <div class="image-browser" key={sourceTab}>
          {sourceTab === 'library' ? <>
            <div class="chips" role="tablist" aria-label={t('image.library')} onKeyDown={(e) => {
              const index = CATEGORIES.indexOf(category)
              const steps = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: CATEGORIES.length - 1 }
              const nextIndex = steps[e.key as keyof typeof steps]
              if (nextIndex === undefined) return
              e.preventDefault()
              const next = CATEGORIES[(nextIndex + CATEGORIES.length) % CATEGORIES.length]
              if (next) {
                setCategory(next)
                e.currentTarget.querySelector<HTMLButtonElement>(`[data-category="${next}"]`)?.focus()
              }
            }}>
              {CATEGORIES.map((c) => (
                <button type="button" role="tab" key={c} id={`${id}-${c}`} data-category={c} aria-selected={category === c}
                  aria-controls={`${id}-library`} tabIndex={category === c ? 0 : -1} onClick={() => setCategory(c)}>
                  {t(`image.cat.${c}` as MessageKey)}
                </button>
              ))}
            </div>
            <div class={`imggrid${category === 'backgrounds' ? ' backgrounds' : ''}`} role="tabpanel" id={`${id}-library`} aria-labelledby={`${id}-${category}`}>
              {shown.map(({ item, url }) => (
                <button type="button" key={item.id} class="imgcard" disabled={busy} onClick={() => void run(() => fromLibrary(item.id))}>
                  <img class="imgcard-preview" src={url} alt="" />
                  <span class="imgcard-name">{t(`image.lib.${item.id}` as MessageKey)}</span>
                </button>
              ))}
            </div>
            <p class="image-license muted small">{t('image.libraryLicense')}</p>
          </> : <>
            {!!mine?.length && <label class="image-search">
              <span>{t('image.search')}</span>
              <input type="search" value={query} onInput={(e) => setQuery(e.currentTarget.value)} />
            </label>}
            {!projectImages?.length && <p class="image-empty muted" role="status">
              {t(listFailed ? 'image.listFailed' : !mine ? 'image.loading' : !mine.length ? 'image.none' : 'image.noResults')}
            </p>}
            {!!projectImages?.length && <div class="imggrid">
              {projectImages.map(({ path, url }) => (
                <div key={path} class="imgcard-wrap">
                  <button type="button" class={`imgcard${path === current ? ' current' : ''}${url ? '' : ' unavailable'}`} aria-current={path === current ? 'true' : undefined}
                    title={path} disabled={busy || !url} onClick={() => onChoose(path)}>
                    {url ? <img class="imgcard-preview" src={url} alt="" loading="lazy" onError={() => {
                      setMine((images) => images?.map((image) => image.url === url ? { path, url: null } : image) ?? null)
                    }} /> : <span class="imgcard-preview imgcard-error">{t('image.unreadable')}</span>}
                    <span class="imgcard-name">{imageName(path)}</span>
                  </button>
                  {url && <button type="button" class="imgcard-edit" title={t('image.edit')} aria-label={`${t('image.edit')}: ${path}`}
                    disabled={busy} onClick={() => void run(async () => {
                      setEditing({ path, grid: await gridFromPng(await fs.readBytes(path)) })
                    }, 'image.editFailed')}>
                    ✎
                  </button>}
                </div>
              ))}
            </div>}
          </>}
        </div>
        <footer class="image-dialog-footer dialog-buttons">
          {error && <p class="dialog-error small" role="alert">{t(error)}</p>}
          {busy && <p class="muted small" role="status">{t('image.working')}</p>}
          <button type="button" disabled={busy} onClick={onClose}>{t('dialog.cancel')}</button>
        </footer>
      </div>
      {drawing && <PixelEditor onSave={async (png) => {
        const path = await saveNewImage(fs, 'images/gezeichnet.png', async () => png)
        setDrawing(false)
        onChoose(path, { source: 'drawn' })
      }} onClose={() => setDrawing(false)} />}
      {editing && <PixelEditor initial={editing.grid} titleKey="draw.editTitle" onSave={async (png) => {
        let path = editing.path
        if (path.toLowerCase().endsWith('.png')) await fs.write(path, png)
        else path = await saveNewImage(fs, path.replace(/\.[^./]+$/, '') + '.png', async () => png)
        setEditing(null)
        onChoose(path, { source: 'drawn' })
      }} onClose={() => setEditing(null)} />}
    </dialog>
  )
}
