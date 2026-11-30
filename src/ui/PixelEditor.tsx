import { useEffect, useRef, useState } from 'preact/hooks'
import { t, useLang } from '../i18n'
import { PALETTE, PixelGrid, type Cell } from './pixelGrid'

type Tool = 'pencil' | 'eraser' | 'fill'
const VIEW = 320
const EXPORT = 64

/** PNG bytes of the grid, scaled up by a whole factor (crisp squares, not smoothed). */
export function gridToPng(grid: PixelGrid): Promise<Uint8Array> {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = EXPORT
  const g = canvas.getContext('2d') as CanvasRenderingContext2D
  const cell = EXPORT / grid.size
  grid.cells.forEach((color, i) => {
    if (!color) return
    g.fillStyle = color
    g.fillRect((i % grid.size) * cell, Math.floor(i / grid.size) * cell, cell, cell)
  })
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? void blob.arrayBuffer().then((b) => resolve(new Uint8Array(b))) : reject(new Error('toBlob failed'))), 'image/png'))
}

/** Reads an existing PNG into an editable grid: nearest palette colour, transparent pixels stay empty. */
export async function gridFromPng(png: Uint8Array, size = 16): Promise<PixelGrid> {
  const bitmap = await createImageBitmap(new Blob([png as BlobPart], { type: 'image/png' }))
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = size
    const g = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D
    g.imageSmoothingEnabled = false
    g.drawImage(bitmap, 0, 0, size, size)
    const pixels = g.getImageData(0, 0, size, size).data
    const cells: Cell[] = []
    for (let i = 0; i < size * size; i++) {
      const at = i * 4
      if ((pixels[at + 3] ?? 0) < 32) {
        cells.push(null)
        continue
      }
      const r = pixels[at] ?? 0
      const gi = pixels[at + 1] ?? 0
      const b = pixels[at + 2] ?? 0
      let best = PALETTE[0] as string
      let distance = Infinity
      for (const color of PALETTE) {
        const cr = parseInt(color.slice(1, 3), 16)
        const cg = parseInt(color.slice(3, 5), 16)
        const cb = parseInt(color.slice(5, 7), 16)
        const d = (r - cr) ** 2 + (gi - cg) ** 2 + (b - cb) ** 2
        if (d < distance) { distance = d; best = color }
      }
      cells.push(best)
    }
    return new PixelGrid(size, cells)
  } finally {
    bitmap.close()
  }
}

/** A small drawing tool for actor pictures: 16×16 or 32×32 squares, 16 colours, pencil, eraser, bucket, undo. */
export function PixelEditor({ onSave, onClose, initial, titleKey = 'draw.title' }: { onSave: (png: Uint8Array) => void; onClose: () => void; initial?: PixelGrid; titleKey?: 'draw.title' | 'draw.editTitle' }) {
  useLang()
  const ref = useRef<HTMLDialogElement>(null)
  const view = useRef<HTMLCanvasElement>(null)
  const [size, setSize] = useState(initial?.size ?? 16)
  const [grid, setGrid] = useState(() => initial ?? new PixelGrid(16))
  const [tool, setTool] = useState<Tool>('pencil')
  const [color, setColor] = useState(PALETTE[4] as string)
  const [, redraw] = useState(0)
  const last = useRef<[number, number] | null>(null)

  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal()
  }, [])

  useEffect(() => {
    const g = view.current?.getContext('2d')
    if (!g) return
    const cell = VIEW / size
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        g.fillStyle = (x + y) % 2 ? '#e8eaee' : '#f8f9fb' // checkerboard = transparent
        g.fillRect(x * cell, y * cell, cell, cell)
        const c = grid.get(x, y)
        if (c) {
          g.fillStyle = c
          g.fillRect(x * cell, y * cell, cell, cell)
        }
      }
    }
  })

  const at = (e: PointerEvent): [number, number] => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
    return [Math.floor(((e.clientX - rect.left) / rect.width) * size), Math.floor(((e.clientY - rect.top) / rect.height) * size)]
  }
  const paint = (x: number, y: number, from: [number, number] | null) => {
    const value: Cell = tool === 'eraser' ? null : color
    const changed = tool === 'fill' ? grid.fill(x, y, value) : grid.line(from?.[0] ?? x, from?.[1] ?? y, x, y, value)
    if (changed) redraw((n) => n + 1)
  }

  function changeSize(next: number) {
    setSize(next)
    setGrid(new PixelGrid(next))
  }

  return (
    <dialog ref={ref} class="dialog pixel-dialog" onCancel={(e) => (e.preventDefault(), onClose())}>
      <div class="dialog-body">
        <h2>{t(titleKey)}</h2>
        <div class="pixel-tools" role="toolbar" aria-label={t('draw.tools')}>
          {(['pencil', 'eraser', 'fill'] as Tool[]).map((name) => (
            <button type="button" key={name} aria-pressed={tool === name} onClick={() => setTool(name)}>
              {t(`draw.${name}` as 'draw.pencil')}
            </button>
          ))}
          <button type="button" onClick={() => grid.undo() && redraw((n) => n + 1)}>
            {t('draw.undo')}
          </button>
          <button type="button" onClick={() => (grid.mark(), grid.clear(), redraw((n) => n + 1))}>
            {t('draw.clear')}
          </button>
          <label class="pixel-size">
            {t('draw.size')}
            <select value={size} onChange={(e) => changeSize(Number(e.currentTarget.value))}>
              <option value={16}>16 × 16</option>
              <option value={32}>32 × 32</option>
            </select>
          </label>
        </div>
        <canvas
          ref={view}
          class="pixel-canvas"
          width={VIEW}
          height={VIEW}
          aria-label={t('draw.canvas')}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture?.(e.pointerId)
            grid.mark()
            const [x, y] = at(e)
            last.current = tool === 'fill' ? null : [x, y]
            paint(x, y, null)
          }}
          onPointerMove={(e) => {
            if (!last.current) return
            const [x, y] = at(e)
            paint(x, y, last.current)
            last.current = [x, y]
          }}
          onPointerUp={() => (last.current = null)}
          onPointerCancel={() => (last.current = null)}
        />
        <div class="pixel-palette" role="group" aria-label={t('draw.colors')}>
          {PALETTE.map((c) => (
            <button
              type="button"
              key={c}
              class="swatch"
              style={{ background: c }}
              aria-label={c}
              aria-pressed={tool !== 'eraser' && color === c}
              onClick={() => (setColor(c), tool === 'eraser' && setTool('pencil'))}
            />
          ))}
        </div>
        <div class="dialog-buttons">
          <button type="button" class="primary" disabled={grid.isBlank()} title={grid.isBlank() ? t('draw.blank') : undefined} onClick={() => void gridToPng(grid).then(onSave)}>
            {t('draw.save')}
          </button>
          <button type="button" onClick={onClose}>
            {t('dialog.cancel')}
          </button>
        </div>
      </div>
    </dialog>
  )
}
