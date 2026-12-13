import { useEffect, useRef, useState } from 'preact/hooks'
import type { AppConfig } from '../config/appConfig'
import { t } from '../i18n'
import type { Catalog } from '../packages/catalog'
import { detectKind } from '../project/manifest'
import { browserKeyValue, loadSettings } from '../project/settings'
import { createBrowserRunner } from '../runtime/browser'
import type { RuntimeConfig } from '../runtime/runner'
import type { Workspace } from '../workspace'
import { storageLow } from './backup'
import { runtimeConfig } from './useProgram'

interface Props {
  config: AppConfig
  workspace: Workspace
  project: string
  catalog: Catalog
  flush: () => Promise<void>
}

const testWorld = 'import miniworlds as mw\nworld = mw.World(160, 120)\nworld.run()\n'

async function checkStorage() {
  const root = await navigator.storage.getDirectory()
  const name = `check-${crypto.randomUUID()}`
  const file = await root.getFileHandle(name, { create: true })
  try {
    const stream = await file.createWritable()
    await stream.write(name)
    await stream.close()
    if (await (await file.getFile()).text() !== name) throw new Error('storage')
    return storageLow(await navigator.storage.estimate()) ? t('backup.full') : t('check.storageOk')
  } finally {
    await root.removeEntry(name)
  }
}

async function checkServer(base: string, signal: AbortSignal) {
  const response = await fetch(`${base}/api/compatibility`, {
    cache: 'no-store', credentials: 'omit', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(6000)]),
  })
  if (!response.ok || !(await response.json()).api) throw new Error('server')
  return t('check.reachable')
}

async function firstFrame(config: AppConfig, settings: RuntimeConfig, cacheOnly: boolean, signal: AbortSignal, progress: (text: string) => void) {
  signal.throwIfAborted()
  const runner = createBrowserRunner(config.pyodideBase, config.miniworldsIndex, cacheOnly)
  const stop = () => runner.dispose()
  signal.addEventListener('abort', stop, { once: true })
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const unsubscribe = runner.subscribe(() => {
      if (runner.state.bootStep) progress(t(`run.boot.${runner.state.bootStep}`))
    })
    await runner.ensureBooted(settings)
    unsubscribe()
    signal.throwIfAborted()
    progress(t('check.drawing'))
    const frame = new Promise<void>((resolve, reject) => {
      runner.subscribe(() => { if (runner.state.presented) resolve() })
      timer = setTimeout(() => reject(new Error('timeout')), 15000)
    })
    const ended = runner.run({ 'main.py': new TextEncoder().encode(testWorld) }, 'main.py', settings, { signal })
      .then(() => { throw new Error('no frame') })
    await Promise.race([frame, ended])
    return runner.state.version
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', stop)
    stop()
  }
}

export function ClassroomCheck({ workspace, project, config, catalog, flush }: Props) {
  const active = useRef<AbortController | null>(null)
  const [results, setResults] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  useEffect(() => () => active.current?.abort(), [])

  async function run() {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    const { signal } = controller
    setBusy(true)
    setResults({})
    const report = (label: string, text: string) => {
      if (!signal.aborted) setResults(previous => ({ ...previous, [label]: text }))
    }
    const storage = t('check.storage'), server = t('check.server'), runtime = t('check.runtime'), offline = t('check.offline')
    const checks = [
      (workspace.kind === 'opfs' ? checkStorage() : Promise.resolve(t('project.memoryWarning')))
        .catch(() => t('check.storageFailed')).then(result => report(storage, result)),
      (config.backendUrl ? checkServer(config.backendUrl, signal) : Promise.resolve(t('check.noServer')))
        .catch(() => t('check.unreachable')).then(result => report(server, result)),
    ]
    let stage = t('check.project')
    try {
      await flush()
      const { fs } = workspace
      const settings = await loadSettings(fs, detectKind(await fs.list()), project, browserKeyValue())
      const options = await runtimeConfig(settings, catalog, fs)
      const version = await firstFrame(config, options, false, signal, text => {
        stage = text
        report(runtime, text)
      })
      report(runtime, t('check.ready', { version: version ?? '–', count: options.packages.length }))
      if (!navigator.serviceWorker?.controller) report(offline, t('check.noCache'))
      else {
        try {
          await firstFrame(config, options, true, signal, text => report(offline, text))
          report(offline, t('check.cached'))
        } catch { report(offline, t('check.cacheFailed')) }
      }
    } catch { report(runtime, t('check.failed', { stage })) }
    finally {
      await Promise.all(checks)
      active.current = null
      if (!signal.aborted) setBusy(false)
    }
  }

  return (
    <details class="classroom-check">
      <summary>{t('check.title')}</summary>
      <p class="small">{t('check.hint', { project })}</p>
      <button type="button" disabled={busy} onClick={() => void run()}>{t(busy ? 'check.busy' : 'check.start')}</button>
      <div role="status">
        {Object.entries(results).map(([label, text]) => <p key={label}><strong>{label}:</strong> {text}</p>)}
      </div>
    </details>
  )
}
