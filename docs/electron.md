# Offline-Desktop-App (Electron)

Die Desktop-App ist **derselbe Editor** wie im Browser, nur in einem eigenen Fenster. Sie lädt die gebaute
Statik von einem lokalen Server auf `127.0.0.1` — nicht per `file://`, denn sonst funktionieren Service Worker,
OPFS-Projekte und `input()` nicht. Es gibt keine zweite Codebasis.

## Voraussetzungen

- Node ≥ 22 und npm (getestet mit Node 24).
- Für Pakete: die üblichen electron-builder-Voraussetzungen plattformspezifisch (Windows: NSIS; macOS: dmg,
  Signierung nur mit Developer ID; Linux: AppImage/deb).

## Bauen und Starten

```sh
npm ci
npm run electron:install          # einmalig: electron und electron-builder in electron/
npm run electron:dev              # build + Offline-Spiegel + Fenster
```

Für verteilbare Pakete (Windows `.exe`, macOS `.dmg`, Linux `.AppImage`/`.deb`):

```sh
npm run electron:pack             # Ausgabe in dist-electron/
```

`build:offline` ist `npm run build && npm run selfhost -- --miniworlds`. Es legt in `dist/` ab:

- `pyodide/v0.29.5/full/` — Pyodide-Kern, micropip, numpy, pygame-ce, jedi, parso (Selbst-Hosting),
- `wheels/` — alle installierbaren miniworlds-Wheels (Stand 29.11.2026: 40 Versionen, 4.0.0.0–4.4.0.18),
- `pypi-miniworlds.json` — die Versionsliste mit lokalen Wheel-Adressen,
- `config.json` — `pyodideBase` und `miniworldsIndex` zeigen auf diese Dateien.

Damit braucht ein frischer Start **keinen** Zugriff auf jsDelivr oder PyPI. Das Versionsmenü, die
Update-Anzeige, der Welt-Worker und der Editor-Hilfe-Worker lesen alle den lokalen Index. Neue miniworlds-
Versionen erscheinen erst nach einem neuen Offline-Build; ein Online-Build zeigt weiter PyPI an.

## Sicherheit und Grenzen

- Das Fenster hat `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`; eine CSP erlaubt Skripte
  und Worker nur vom eigenen (lokalen) Ursprung. Links in anderen Anwendungen öffnen den Standardbrowser.
- Projekte liegen im OPFS des Chromium/Electron-Profils, genau wie im Browser. Ein Profilwechsel oder das
  Löschen der App-Daten löscht auch die Projekte — weiterhin regelmäßig als ZIP sichern.
- Die App bringt **keinen** Auto-Updater mit: eine neue Version bedeutet ein neues Paket. Modeleinrichtung,
  Klassencode und Aufgabenlinks funktionieren offline nur, wenn die Dateien im Projekt liegen.
- Moodle-Codes (`?project-code=1`, `#lti=`) und das Klassen-Backend brauchen Netz; ein Schulnetz ohne
  Backend-Zugriff kann weiterhin lokal und per ZIP arbeiten. Mehrspieler braucht einen erreichbaren Relay.
- Für Tablets/Schulchromebooks mit Browser ist weiterhin die PWA (`dist/` auf einem Webserver) das Mittel der
  Wahl; Electron ist für Geräte mit installierbaren Desktop-Programmen gedacht.

## Prüfen

- `npm test` — auch Tests für den lokalen Server, den Offline-Index und die Wheel-Auswahl.
- `npm run build:offline` — muss ohne Fehler durchlaufen und `dist/config.json` mit `miniworldsIndex` erzeugen.
- `npm run electron:dev` — Fenster öffnet, Projekt startet ohne Netz (nach dem ersten Build).
