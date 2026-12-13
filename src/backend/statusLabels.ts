import type { Lang } from '../i18n'
import type { SyncStatus } from './projects'

/** Statustexte der Server-Verbindung, an einer Stelle für Kopfleiste (Konto-Menü) und Panel. */
export function statusLabels(lang: Lang): Record<SyncStatus, string> {
  const tr = (de: string, en: string) => (lang === 'de' ? de : en)
  return {
    saved: tr('Auf dem Server gespeichert', 'Saved on the server'),
    pending: tr('Änderungen noch lokal', 'Changes still local'),
    saving: tr('Wird gespeichert…', 'Saving…'),
    offline: tr('Speichern fehlgeschlagen · Entwurf bleibt lokal', 'Save failed · draft kept locally'),
    conflict: tr('Neuerer Serverstand · Entwurf bleibt lokal', 'Newer server version · draft kept locally'),
    login: tr('Bitte erneut mit Code anmelden · Entwurf bleibt lokal', 'Sign in with your code again · draft kept locally'),
    readonly: tr('Schreibgeschützt', 'Read only'),
  }
}
