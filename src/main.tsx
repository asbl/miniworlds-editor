import { render } from 'preact'
import { loadAppConfig } from './config/appConfig'
import { EmbedApp } from './embed/EmbedApp'
import { GalleryPlayer } from './play/GalleryPlayer'
import { PlayApp } from './play/PlayApp'
import { isPlayHash } from './share/payload'
import { App } from './ui/App'
import { ErrorBoundary, FatalScreen } from './ui/ErrorBoundary'
import { watchGlobalErrors } from './ui/globalErrors'
import { createBrowserStore } from './workspace'
import { getLang, onLangChange, t } from './i18n'
import { prefetchAllowed, prefetchRuntime } from './runtime/prefetch'
import './style.css'

watchGlobalErrors()

async function start() {
  document.documentElement.lang = getLang()
  const applyTitle = () => (document.title = t('app.title.long'))
  applyTitle()
  onLangChange(applyTitle)
  const root = document.getElementById('app') as HTMLElement | null
  if (!root) return

  try {
    const config = await loadAppConfig()
    // the first Run needs ~10 MB of Python: start fetching it now, while the editor itself is still being built
    if (prefetchAllowed()) void prefetchRuntime(config.pyodideBase)
    const params = new URLSearchParams(location.search)
    const page =
      params.get('embed') === '1' && params.get('player') === '1' ? (
        <GalleryPlayer config={config} />
      ) : params.get('embed') === '1' ? (
        <EmbedApp config={config} />
      ) : isPlayHash(location.hash) ? (
        <PlayApp config={config} />
      ) : (
        <App store={await createBrowserStore()} config={config} />
      )
    render(<ErrorBoundary>{page}</ErrorBoundary>, root)
  } catch (error) {
    // a start failure (storage blocked, a damaged build) must explain itself instead of leaving an empty page
    console.error('Editor could not start', error)
    render(<FatalScreen error={error} />, root)
  } finally {
    // the static loading hint in index.html is only a fallback for a page whose script never runs
    document.getElementById('boot-fallback')?.remove()
  }
}

void start()
