// Desktop shell: a normal browser window pointed at the bundled editor on 127.0.0.1.
// The editor itself is unchanged — same code, same PWA/Service Worker, same OPFS projects.
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, dialog, shell } from 'electron'
import { serve } from './server.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const dist = app.isPackaged ? join(process.resourcesPath, 'dist') : join(here, '..', 'dist')

if (!existsSync(join(dist, 'index.html'))) {
  // Without a build there is nothing to show; say so instead of a blank window.
  app.whenReady().then(() => {
    dialog.showErrorBox('miniworlds Editor', `Kein Build gefunden: ${dist}\nBitte zuerst „npm run build:offline“ ausführen.`)
    app.quit()
  })
} else {
  let server = null

  /**
   * Links to other sites belong in the browser; the editor's own popups stay in the app: "world in its own window"
   * opens `about:blank` first and writes the canvas into it, which has the origin `null` — allow it before the check.
   */
  const wire = (window) => {
    window.webContents.setWindowOpenHandler(({ url }) => {
      if (url === 'about:blank') return { action: 'allow' }
      try {
        if (new URL(url).origin === server?.origin) return { action: 'allow' }
      } catch { /* malformed address: treat it as external */ }
      if (/^https?:\/\//i.test(url)) void shell.openExternal(url)
      return { action: 'deny' }
    })
  }
  app.on('browser-window-created', (_, window) => wire(window))

  app.whenReady().then(async () => {
    try {
      server = await serve(dist)
    } catch (error) {
      dialog.showErrorBox('miniworlds Editor', `Lokaler Server konnte nicht starten: ${error}`)
      app.quit()
      return
    }

    const window = new BrowserWindow({
      width: 1440,
      height: 900,
      minWidth: 820,
      title: 'miniworlds Editor',
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
        spellcheck: false,
      },
    })

    wire(window)
    await window.loadURL(server.origin)
  })

  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', () => void server?.close())
}
