// Browser probe for the offline build: build with `npm run build:offline`, then
//   npm i --no-save playwright-core && node audit/editor-changes-2026-11-29/browser.mjs
// Blocks every non-local request, so a working run proves that wheels, index and Pyodide come from dist/.
import { chromium } from 'playwright-core'
import { serve } from '../../electron/server.mjs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const EXE = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`

const server = await serve(join(ROOT, 'dist'))
const browser = await chromium.launch({ executablePath: EXE, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] })
const context = await browser.newContext({ locale: 'de-DE', viewport: { width: 1440, height: 900 } })
await context.addInitScript("localStorage.setItem('miniworlds-editor.welcomed','1'); localStorage.setItem('miniworlds-editor.prefs', JSON.stringify({sidebar:'files'}))")
const page = await context.newPage()
let ok = true
const check = (name, condition) => { console.log((condition ? 'ok   ' : 'FAIL ') + name); ok = ok && condition }

const external = []
const errors = []
await page.route('**/*', (route) => {
  const url = route.request().url()
  if (!/^http:\/\/(127\.0\.0\.1|localhost):/.test(url)) { external.push(url); return route.abort() }
  return route.continue()
})
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 300)))
await page.goto(server.origin)
let ready = false
for (let i = 0; i < 600; i++) {
  try { if (/Bereit|Ready/.test(await page.innerText('.world-status'))) { ready = true; break } } catch {}
  await page.waitForTimeout(200)
}
check('boots completely offline', ready)
check('no request to PyPI or a CDN', external.length === 0)
check('no browser errors', errors.length === 0)

if (ready) {
  await page.locator('.tree .row-main', { hasText: 'main.py' }).click()
  await page.click('.cm-content')
  await page.keyboard.press('Control+A')
  await page.keyboard.insertText('import miniworlds as mw\nprint("OFFLINE-HELLO")\n')
  await page.click('.toolbar .run')
  let ran = false
  for (let i = 0; i < 200; i++) {
    try { if ((await page.innerText('.console-lines')).includes('OFFLINE-HELLO')) { ran = true; break } } catch {}
    await page.waitForTimeout(200)
  }
  check('a program runs from the mirrored wheel', ran)
  await page.getByRole('button', { name: 'Projekt:' }).click()
  await page.getByRole('menuitem', { name: 'Python …' }).click()
  const versions = await page.locator('dialog[open]').innerText()
  check('all mirrored versions are listed', versions.includes('4.4.0.18') && versions.includes('4.0.0.0'))
}

await browser.close()
await server.close()
process.exit(ok ? 0 : 1)
