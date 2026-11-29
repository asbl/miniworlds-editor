import { decode, encode } from './client'
import type { Workspace } from '../workspace'

/**
 * "Als Beispiel in die Galerie stellen": Der Editor kennt keine Lehrer-Cookies. Das Menü öffnet
 * daher das Backend-Popup /teacher/offer; dieses bestätigt per postMessage die Lehrer-Session
 * ("ready") und der Editor antwortet mit dem aktuellen Projekt ("offer"). Das Popup legt dann
 * Projekt + Aufgabe an und veröffentlicht sie optional (POST /api/teacher/offers).
 */
export interface OfferPayload {
  title: string
  save: { source: string; db: string | null; files: Record<string, string> }
}

export function backendOrigin(base: string): string {
  return new URL(base, location.href).origin
}

export function openOfferPopup(base: string): Window | null {
  return window.open(backendOrigin(base) + '/teacher/offer', 'miniworlds-offer', 'width=640,height=800')
}

/** Beantwortet jede ready-Nachricht des Popups mit dem Projekt-Payload (z. B. erneut nach einem Login-Reload im Popup). */
export function respondToOfferPopup(popup: Window, base: string, getPayload: () => Promise<OfferPayload>): () => void {
  const origin = backendOrigin(base)
  const onMessage = (event: MessageEvent) => {
    if (event.source !== popup || event.origin !== origin) return
    if (event.data?.app !== 'miniworlds-backend' || event.data?.type !== 'ready') return
    void getPayload().then(
      payload => popup.postMessage({ app: 'miniworlds-editor', type: 'offer', ...payload }, origin),
      error => popup.postMessage({ app: 'miniworlds-editor', type: 'error', message: error instanceof Error ? error.message : String(error) }, origin),
    )
  }
  window.addEventListener('message', onMessage)
  return () => window.removeEventListener('message', onMessage)
}

/** Aktuelle Projektdateien im Save-Format des Backends (base64). */
export async function collectOfferPayload(workspace: Workspace, name: string): Promise<OfferPayload> {
  const entries = await workspace.fs.list()
  const files: Record<string, string> = {}
  for (const e of entries) if (e.kind === 'file') files[e.path] = encode(await workspace.fs.readBytes(e.path))
  const source = files['main.py'] ? new TextDecoder().decode(decode(files['main.py'])) : ''
  return { title: name, save: { source, db: files['save.db'] ?? null, files } }
}
