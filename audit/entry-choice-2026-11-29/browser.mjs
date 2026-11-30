// Browser probe for the start-file choice and the share link (audit evidence, mirrors test/entry.py).
// Setup: npm run build, then `npx vite preview --port 4173` and `npm i --no-save playwright-core`,
// then `node audit/entry-choice-2026-11-29/browser.mjs` (Chromium from ~/.cache/ms-playwright or $CHROME).
import { chromium } from 'playwright-core'

const EXE = process.env.CHROME ?? `${process.env.HOME}/.cache/ms-playwright/chromium-1255/chrome-linux64/chrome`
const URL = process.env.URL ?? 'http://localhost:4173/'
const browser = await chromium.launch({ executablePath: EXE, args: ['--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage'] })
const context = await browser.newContext({ locale: 'de-DE', viewport: { width: 1300, height: 800 } })
await context.addInitScript("localStorage.setItem('miniworlds-editor.prefs', JSON.stringify({sidebar:'files'})); localStorage.setItem('miniworlds-editor.welcomed','1')")
const page = await context.newPage()
let ok = true
const check = (name, condition) => { console.log((condition ? 'ok   ' : 'FAIL ') + name); ok = ok && condition }
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)))
await page.goto(URL)
await page.waitForSelector('.cm-content')
const consoleText = () => page.innerText('.console-lines')
const dialogText = async () => ((await page.locator('dialog[open]').count()) ? page.innerText('dialog[open]') : '')
const eventually = async (fn, timeout = 60000) => {
  const end = Date.now() + timeout
  while (Date.now() < end) { try { if (await fn()) return true } catch {} await page.waitForTimeout(200) }
  return false
}

import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const dir = join(mkdtempSync(join(tmpdir(), 'mw-entry-')), 'Auswahl')
mkdirSync(dir, { recursive: true })
writeFileSync(join(dir, 'start.py'), 'print("aus start.py")\n')
writeFileSync(join(dir, 'helfer.py'), 'X = 1\n')
await page.locator('input[webkitdirectory]').setInputFiles(dir)

check('import explains that main.py is missing', await eventually(async () => (await dialogText()).includes('keine main.py'), 20000))
await page.locator('dialog[open]').getByRole('button', { name: 'OK' }).click()

await page.click('.toolbar .run')
check('Start asks which file is the starter', await eventually(async () => (await dialogText()).includes('Startdatei wählen'), 10000))
const dlg = await dialogText()
check('all Python files are offered', dlg.includes('start.py') && dlg.includes('helfer.py'))
await page.locator('dialog[open]').getByRole('button', { name: 'Abbrechen' }).click()
check('cancelling runs nothing', await eventually(async () => (await page.locator('dialog[open]').count()) === 0, 5000) && !(await consoleText()).includes('aus start.py'))

await page.click('.toolbar .run')
await eventually(async () => (await dialogText()).includes('Startdatei wählen'), 10000)
await page.locator('dialog[open] label.inline', { hasText: 'start.py' }).click()
await page.locator('dialog[open] button.primary').click()
check('the chosen file runs', await eventually(async () => (await consoleText()).includes('aus start.py'), 60000), await consoleText())
check('and the program ends', await eventually(async () => (await consoleText()).includes('Programm beendet'), 10000))

await page.click('.toolbar .run')
check('choice is remembered: no dialog, same file again', await eventually(async () => (await consoleText()).split('aus start.py').length - 1 === 2, 60000) && (await page.locator('dialog[open]').count()) === 0)
check('choice stored as entry', (await page.evaluate(() => JSON.parse(localStorage.getItem('miniworlds-editor.settings.Auswahl') ?? '{}').entry)) === 'start.py')

// ---- sharing: the link carries the chosen start file and plays it
await page.getByRole('button', { name: 'Projekt:' }).click()
await page.getByRole('menuitem', { name: 'Teilen als Link' }).click()
const shareDlg = page.locator('dialog[open]')
check('the share dialog opens', await eventually(async () => (await shareDlg.locator('.share-link').count()) === 1, 5000))
const link = await shareDlg.locator('.share-link').inputValue()
await shareDlg.getByRole('button', { name: 'OK' }).click()
await page.waitForSelector('dialog[open]', { state: 'detached' })
const play = await context.newPage()
const perrors = []
play.on('pageerror', (e) => perrors.push(String(e)))
await play.goto(link)
check('the play page runs the chosen start file', await eventually(async () => ((await play.locator('.play-console').textContent()) || '').includes('aus start.py'), 120000), await play.locator('.play-console').textContent())
check('no page errors on the play page', perrors.length === 0, JSON.stringify(perrors))

// ---- opening the played game in the editor keeps the chosen start file
await play.getByRole('button', { name: 'Im Editor öffnen' }).click()
await play.waitForSelector('.cm-content', { timeout: 30000 })
check('the copy is a project of its own', await eventually(async () => (await play.innerText('.topbar')).includes('Auswahl 2'), 10000), await play.innerText('.topbar'))
await play.click('.toolbar .run')
check('the copy starts without asking', await eventually(async () => (await play.innerText('.console-lines')).includes('aus start.py'), 120000) && (await play.locator('dialog[open]').count()) === 0, await play.innerText('.console-lines'))
await play.close()

// ---- a single .py file: no question at all
const single = join(mkdtempSync(join(tmpdir(), 'mw-single-')), 'Einzeln')
mkdirSync(single, { recursive: true })
writeFileSync(join(single, 'allein.py'), 'print("aus allein.py")\n')
await page.locator('input[webkitdirectory]').setInputFiles(single)
check('importing explains again', await eventually(async () => (await dialogText()).includes('keine main.py'), 20000))
await page.locator('dialog[open]').getByRole('button', { name: 'OK' }).click()
await page.click('.toolbar .run')
check('a single Python file starts without asking', await eventually(async () => (await consoleText()).includes('aus allein.py'), 60000) && (await page.locator('dialog[open]').count()) === 0)

check('no page errors', errors.filter((e) => !e.includes('Failed to load resource')).length === 0)
if (errors.length) console.log('errors:', errors.slice(0, 5))

await browser.close()
process.exit(ok ? 0 : 1)
