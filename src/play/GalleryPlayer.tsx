import { useEffect, useState } from 'preact/hooks'
import type { AppConfig } from '../config/appConfig'
import { EmbedBridge, type BridgeWindow } from '../embed/bridge'
import { decodeContent, EmbedError } from '../embed/protocol'
import { setLang, t, useLang } from '../i18n'
import { ENTRY_DEFAULT, MANIFEST_FILE, parseManifest } from '../project/manifest'
import { parseRequirements, REQUIREMENTS_FILE } from '../project/requirements'
import { cleanRequirements } from '../project/settings'
import { PlayApp, type PlayProject } from './PlayApp'

export function GalleryPlayer({ config }: { config: AppConfig }) {
  useLang()
  const [loaded, setLoaded] = useState<{ project: PlayProject; revision: number } | null>(null)
  useEffect(() => {
    const bridge = new EmbedBridge(window as unknown as BridgeWindow, config.embedOrigins, (message) => {
      if (message.type !== 'load') return
      const encoder = new TextEncoder()
      const decoder = new TextDecoder()
      const files = Object.fromEntries(Object.entries(message.files).map(([path, content]) => {
        const decoded = decodeContent(content)
        return [path, typeof decoded === 'string' ? encoder.encode(decoded) : decoded]
      }))
      const manifest = parseManifest(decoder.decode(files[MANIFEST_FILE]))
      const entry = Object.hasOwn(files, manifest.entry) ? manifest.entry : ENTRY_DEFAULT
      if (!Object.hasOwn(files, entry)) throw new EmbedError('No entry file')
      const requirements = parseRequirements(decoder.decode(files[REQUIREMENTS_FILE]))
      if (message.lang) setLang(message.lang, false)
      const project = { files, entry, name: manifest.name, miniworlds: manifest.miniworlds, packages: cleanRequirements([...manifest.packages, ...requirements]) }
      setLoaded((previous) => ({ project, revision: (previous?.revision ?? 0) + 1 }))
      bridge.send({ type: 'loaded', id: message.id })
    }, ['gallery-player'])
    bridge.start()
    return () => bridge.stop()
  }, [config.embedOrigins])

  return loaded ? <PlayApp key={loaded.revision} config={config} project={loaded.project} /> : <p role="status">{t('play.loading')}</p>
}
