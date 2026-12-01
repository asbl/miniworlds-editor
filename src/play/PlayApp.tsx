import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { AppConfig } from '../config/appConfig'
import { LANG_NAMES, LANGS, setLang, t, useLang } from '../i18n'
import { LIBRARY, libraryBytes, placeholderBytes } from '../miniworlds/imageLibrary'
import { saveMeta } from '../miniworlds/meta'
import type { Provenance } from '../miniworlds/provenance'
import { Catalog } from '../packages/catalog'
import { detectKind, ENTRY_DEFAULT } from '../project/manifest'
import { isImagePath } from '../project/search'
import { browserKeyValue, saveSettings } from '../project/settings'
import { createBrowserRunner, rememberMuted } from '../runtime/browser'
import { attachInput } from '../runtime/input'
import type { Runner } from '../runtime/runner'
import { createBrowserStore } from '../workspace'
import { Console } from '../ui/Console'
import { useRunnerState } from '../ui/hooks'
import { Menu } from '../ui/Menu'
import { rememberProject, uniqueProjectName } from '../ui/projectOps'
import { TouchPad } from '../ui/TouchPad'
import { creditKinds, decodePayload, materialize, ShareError, type SharePayload } from '../share/payload'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

type RegisteredKey = { name: string; code: number | null }
type KeyboardControls = { keys: RegisteredKey[]; generic: boolean }

export interface PlayProject {
  name: string
  files: Record<string, Uint8Array>
  entry: string
  miniworlds: string | null
  packages: string[]
  payload?: SharePayload
}

async function load(): Promise<PlayProject> {
  const payload = decodePayload(location.hash)
  const files = await materialize(payload, {
    library: async (id) => {
      const item = LIBRARY.find((l) => l.id === id)
      return item ? libraryBytes(item) : null
    },
    placeholder: placeholderBytes,
  })
  if (!(payload.entry in files)) throw new ShareError(`the game has no start file "${payload.entry}"`)
  const { name, entry, miniworlds, packages } = payload
  return { payload, name, entry, miniworlds, packages, files }
}

/** A shared game: only the world, a start button and (on touch screens) arrow keys. Opens the project in the editor on request. */
export function PlayApp({ config, runner: injected, project }: { config: AppConfig; runner?: Runner; project?: PlayProject }) {
  const lang = useLang()
  const runner = useMemo(() => injected ?? createBrowserRunner(config.pyodideBase, config.miniworldsIndex), [injected, config.pyodideBase, config.miniworldsIndex])
  const catalog = useMemo(() => new Catalog(browserKeyValue(), undefined, config.miniworldsIndex), [config.miniworldsIndex])
  const state = useRunnerState(runner)
  const slot = useRef<HTMLDivElement>(null)
  const [loaded, setLoaded] = useState<PlayProject | null>(project ?? null)
  const [problem, setProblem] = useState<string | null>(null)
  const launch = useRef<symbol | null>(null)
  const [started, setStarted] = useState(false)
  const [keys, setKeys] = useState<KeyboardControls>({ keys: [], generic: false })
  const [consoleOpen, setConsoleOpen] = useState(false)
  const [, updateAudio] = useState(0)
  const gallery = project !== undefined
  const screen = useRef<HTMLDivElement>(null)
  const touch = useMemo(() => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches, [])

  useEffect(() => {
    if (gallery) return
    const again = () => location.reload()
    window.addEventListener('hashchange', again)
    return () => window.removeEventListener('hashchange', again)
  }, [])

  useEffect(() => {
    if (gallery) return
    load().then(
      (result) => {
        setLoaded(result)
        document.title = `${result.name} – ${t('app.title')}`
      },
      (error) => setProblem(error instanceof ShareError ? t('play.broken', { reason: error.message }) : String(error)),
    )
  }, [])

  async function start() {
    if (!loaded || launch.current) return
    const request = Symbol()
    launch.current = request
    setStarted(true)
    if (gallery) {
      setConsoleOpen(false)
      setKeys({ keys: [], generic: false })
    }
    runner.clearConsole()
    await Promise.race([catalog.load(), sleep(2500)])
    if (launch.current !== request) return
    try {
      const run = runner.run(loaded.files, loaded.entry, { miniworlds: loaded.miniworlds ?? catalog.data?.latest ?? null, packages: loaded.packages })
      if (gallery) runner.canvas.focus()
      await run
    } catch (error) {
      if (!(error instanceof Error && error.message === t('run.cancelled'))) runner.note(String(error), 'stderr')
    } finally {
      if (launch.current === request) launch.current = null
    }
  }

  // the game starts by itself on arrival; a click is not needed (sound is not played anyway)
  useEffect(() => {
    if (loaded && !started) void start()
  }, [loaded])

  useEffect(() => {
    if (state.phase !== 'running') return
    launch.current = null
    if (gallery) runner.canvas.focus()
  }, [runner, gallery, state.phase])

  useEffect(() => {
    if (!gallery || state.phase !== 'running') return
    let disposed = false
    let timer: ReturnType<typeof setTimeout>
    async function readKeys() {
      const result = await runner.rpc<KeyboardControls>('keyboard')
      if (disposed) return
      if (result.ok && result.value) setKeys(result.value)
      timer = setTimeout(() => void readKeys(), 600)
    }
    void readKeys()
    return () => { disposed = true; clearTimeout(timer) }
  }, [runner, gallery, state.phase])

  useEffect(() => () => {
    launch.current = null
    if (!injected) runner.dispose()
  }, [runner, injected])

  // the world's canvas lives in the worker; mount the current one and forward input
  useEffect(() => {
    const canvas = runner.canvas
    canvas.setAttribute('aria-label', t('run.canvasLabel'))
    slot.current?.replaceChildren(canvas)
    return attachInput(canvas, (event) => runner.sendInput(event), undefined, gallery)
  }, [runner, gallery, state.canvasGeneration])

  async function openInEditor() {
    if (!loaded?.payload) return
    const { payload, files } = loaded
    const store = await createBrowserStore()
    const name = await uniqueProjectName(store, payload.name)
    const ws = await store.open(name)
    for (const [path, bytes] of Object.entries(files)) await ws.fs.write(path, bytes)
    // a start file chosen in the editor travels along; without a project.toml to hold it, remember it for the copy
    const kind = detectKind(await ws.fs.list())
    if (kind !== 'project' && loaded.entry !== ENTRY_DEFAULT) {
      await saveSettings(ws.fs, kind, name, browserKeyValue(), { miniworlds: payload.miniworlds, packages: payload.packages, entry: loaded.entry })
    }
    const images: Provenance = {}
    for (const { path, id } of payload.library) images[path] = { source: 'library', id }
    for (const path of payload.withheld) images[path] = { source: 'upload' }
    for (const path of payload.shared) images[path] = { source: 'upload', shareable: true }
    for (const path of Object.keys(files)) if (isImagePath(path) && !images[path]) images[path] = { source: 'drawn' }
    await saveMeta(ws.fs, { journal: [], tasks: [], tasksDone: {}, images })
    rememberProject(name)
    location.assign(location.pathname) // without the link part: the editor opens the project that was just made
  }

  const booting = state.phase === 'booting' || (started && state.phase === 'ready' && state.lines.length === 0 && state.mode === null)
  const bootText = state.phase === 'booting' ? t(`run.boot.${state.bootStep ?? 'pyodide'}` as 'run.boot.pyodide') : null
  const credits = loaded?.payload ? creditKinds(loaded.payload) : null
  const hasError = state.lines.some((l) => l.kind === 'stderr')
  const output = state.lines.findLast((line) => line.kind === 'stdout')
  useEffect(() => {
    if (output || state.failed) setConsoleOpen(true)
  }, [output?.id, state.failed])
  const starting = gallery && state.phase === 'running' && !state.presented && !state.input
  const consoleOnly = gallery && state.phase === 'ready' && !state.presented && !!output
  const phase = state.phase === 'booting' ? 'idle' : state.phase
  const playerStatus = state.failed ? t('run.crashed') : bootText ?? t(starting ? 'play.loading' : `run.state.${phase}`)

  if (problem) {
    return (
      <div class="play play-problem">
        <h1>{t('app.title')}</h1>
        <p role="alert">{problem}</p>
        <a href={location.pathname}>{t('play.toEditor')}</a>
      </div>
    )
  }

  return (
    <div class={gallery ? 'play gallery-play' : 'play'} ref={screen} data-phase={state.phase}
      data-presented={String(state.presented)} data-failed={String(state.failed)}>
      <header class="topbar">
        {!gallery && <h1 class="brand">{loaded?.name ?? t('app.title')}</h1>}
        {gallery && (
          <span class="player-status" role="status">{playerStatus}</span>
        )}
        <span class="spacer" />
        {gallery && (state.phase === 'running' || state.phase === 'booting') && (
          <button type="button" onClick={() => void runner.stop()}>{t('run.stop')}</button>
        )}
        {(!gallery || state.phase !== 'booting') && (
          <button type="button" onClick={() => void start()} disabled={!loaded || state.phase === 'booting' || state.phase === 'stopping'}>
            {gallery ? t(started ? 'play.restart' : 'run.run') : `↻ ${t('play.restart')}`}
          </button>
        )}
        {gallery && state.audioUsed && runner.audio?.setMuted && (
          <button type="button" aria-pressed={runner.audio.isMuted} onClick={() => {
            const muted = !runner.audio?.isMuted
            runner.audio?.setMuted?.(muted)
            rememberMuted(muted)
            updateAudio((n) => n + 1)
          }}>{t(runner.audio.isMuted ? 'world.unmute' : 'world.mute')}</button>
        )}
        {gallery && document.fullscreenEnabled && (
          <button type="button" onClick={() => {
            const toggle = document.fullscreenElement ? document.exitFullscreen() : screen.current?.requestFullscreen()
            void toggle?.then(() => runner.canvas.focus()).catch((error) => runner.note(String(error), 'stderr'))
          }}>{t('world.fullscreen')}</button>
        )}
        {!gallery && <>
          <button type="button" onClick={() => void openInEditor().catch((e) => runner.note(String(e), 'stderr'))} disabled={!loaded}>
            {t('play.openEditor')}
          </button>
          <Menu label={`🌐 ${LANG_NAMES[lang]} ▾`} title={t('lang.label')} align="right" items={LANGS.map((l) => ({ label: LANG_NAMES[l], checked: l === lang, onSelect: () => setLang(l) }))} />
        </>}
      </header>
      {gallery && (keys.keys.length > 0 || keys.generic) && (
        <div class="player-keys" role="group" aria-label={t('play.keyboard')}>
          <span>{t('play.keyboard')}</span>
          {keys.keys.map(({ name, code }) => {
            const label = keyLabel(name)
            if (!touch || code === null) return <kbd key={name}>{label}</kbd>
            const unicode = name === 'space' ? ' ' : name.length === 1 ? name : ''
            const send = (kind: 'keydown' | 'keyup') => runner.sendInput({ kind, key: code, unicode, mod: 0 })
            return <button type="button" class="player-key" key={name}
              onPointerDown={(event) => {
                event.preventDefault()
                event.currentTarget.setPointerCapture(event.pointerId)
                send('keydown')
              }}
              onPointerUp={() => send('keyup')} onPointerCancel={() => send('keyup')}
              onClick={(event) => {
                if (event.detail === 0) { send('keydown'); send('keyup') }
              }}><kbd>{label}</kbd></button>
          })}
          {keys.generic && keys.keys.length === 0 && <span>{t('play.genericKeyboard')}</span>}
        </div>
      )}
      <main class="play-stage" hidden={consoleOnly}>
        <div class="play-world">
          <div ref={slot} />
          {(bootText || starting || (booting && !loaded)) && <p class="play-status" role={gallery ? undefined : "status"}>{bootText ?? t('play.loading')}</p>}
        </div>
        {touch && (!gallery || (keys.generic && keys.keys.length === 0)) && <TouchPad send={(event) => runner.sendInput(event)} />}
      </main>
      {gallery ? (
        <Console lines={state.lines} waiting={state.input} onAnswer={(text) => runner.answerInput(text)}
          onClear={() => runner.clearConsole()} disclosure={{ open: consoleOpen, toggle: () => setConsoleOpen(!consoleOpen) }} />
      ) : (
        <>
          <details class="play-console" open={hasError}>
            <summary>{t('console.title')}</summary>
            <Console lines={state.lines} onClear={() => runner.clearConsole()} onJump={() => {}} />
          </details>
          <footer class="play-credits small muted">
            {t('play.madeWith')}
            {credits?.library && ` ${t('play.creditLibrary')}`}
            {credits?.shared && ` ${t('play.creditShared')}`}
            {credits?.withheld && ` ${t('play.creditWithheld')}`}
          </footer>
        </>
      )}
    </div>
  )
}

const arrows: Record<string, string> = { up: '↑', down: '↓', left: '←', right: '→' }

function keyLabel(key: string) {
  if (key === 'space') return t('play.space')
  return Object.hasOwn(arrows, key) ? arrows[key] : key.replaceAll('_', ' ').toUpperCase()
}
