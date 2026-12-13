# miniworlds-editor

Leichtgewichtiger, miniworlds-first Editor im Browser (Pyodide-first). Siehe [PLAN.md](PLAN.md).

```sh
npm install
npm run dev        # Entwicklungsserver
npm test           # Unit-Tests (Vitest)
npm run build      # Typecheck + Produktions-Build nach dist/ (inkl. Service Worker)
npm run size       # Größenbudget prüfen (Shell ≤ 2 MB gzip, Hintergrund-WASM ≤ 5 MB gzip)
npm run selfhost   # Pyodide nach dist/pyodide/ legen (Schulnetze ohne CDN)
npm run build:offline  # zusätzlich miniworlds-Wheels + Versionsliste spiegeln (komplett offline)
npm run electron:install   # einmalig: Electron in electron/ installieren
npm run electron:dev       # Offline-Build bauen und Desktop-Fenster öffnen
npm run electron:pack      # Installer für Windows/macOS/Linux nach dist-electron/
npm run api-docs           # deutsche Referenztexte aus einem miniworlds-Checkout neu erzeugen (--check prüft)
```

Weiterführend: [Veröffentlichen, Offline, config.json](docs/deploy.md) · [Offline-Desktop-App](docs/electron.md) · [Einbetten in Moodle per postMessage](docs/embed.md) · [Start aus Moodle per LTI 1.3](docs/lti.md) · [Gemeinsam arbeiten (Relay)](docs/collab.md).

Browsertests (brauchen Netz für Pyodide und PyPI; Python mit Playwright): `npm run build`, dann
- gegen `npx vite preview --port 4173`: Editor-Kern `test/smoke.py`, Dateien-Seitenleiste `test/files.py`, Python-Laufzeit `test/run.py`, miniworlds-Ansicht `test/miniworlds.py`, Vorlagen und Bilder `test/templates.py`, Editor-Hilfen `test/assist.py`, schmale Bildschirme `test/responsive.py`, Verlauf `test/history.py`, Welt in Fenster/Vollbild/Tab `test/world.py`, `input()` `test/input.py`, Links für Aufgaben `test/launch.py`, Ton `test/sound.py`, Klasse umbenennen `test/rename.py`, Startdatei ohne main.py wählen `test/entry.py`, Content-Security-Policy `test/csp.py`, Speicher (Linux) `test/memory.py`, Barrierefreiheit (axe) `test/a11y.py`, Angebot des Experimentiermodus `test/experiment.py`, Hilfen für Schüler (Fehlerkarte, Ideen und Tipps, Weltbild) `test/help.py`, Robustheit (zwei Tabs, fehlgeschlagener Autosave mit ZIP-Rettung, Boot-Timeout) `test/robustness.py`;
- mit eigenem Server (kein Preview nötig): PWA und Offline `test/pwa.py`, Einbetten `test/embed.py`, Selbst-Hosting `test/selfhost.py`.

Aufruf: `python test/<name>.py [chromium|firefox]`; die Suiten selbst stehen unter `test/` (die Aufzählung oben nennt
die wichtigsten). Die CI (`.github/workflows/ci.yml`) führt Unit-Tests, Build, Größenbudget und alle Browsertests in
Chromium aus — außer `test/live.py` (prüft eine veröffentlichte Seite), `test/template_games.py` (braucht einen
miniworlds-Checkout) und `test/backend.py` (läuft im Backend-Workflow).

Lizenz: MIT.

Der [optionale Git-Modus](docs/git-mode.md) bietet Klonen, lokale Commits, Pull und
Push. Aktivierung unter **⚙ → Git-Modus aktivieren (erweitert)**; ohne Aktivierung
bleiben die Git-Werkzeuge ausgeblendet. Für GitHub ist ein vertrauenswürdiger
Git-CORS-Proxy erforderlich (Hosting-Hinweise in der Dokumentation).


Das optionale Unterrichtsbackend liegt separat in
[miniworlds-editor-backend](https://github.com/asbl/miniworlds-editor-backend).
Der Editor lässt sich ohne dieses Repository klonen, bauen und verwenden.
[Backend-Anbindung und Kompatibilitätsprüfung](docs/backend.md).

## Extra packages

Projects may list packages in a `requirements.txt` (one per line, e.g. `miniworlds_physics`); they are installed with micropip
before the program runs, in addition to those chosen under *Python → Packages*.
