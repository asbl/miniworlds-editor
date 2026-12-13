# Verifikation zum Audit konto-2026-12-13 (13. Dezember 2026)

Alle Kommandos lokal gegen den Arbeitsbaum (Stand nach der Remount-Korrektur), Node über `env -u LD_LIBRARY_PATH` (die gebundelte
libstdc++ der Agent-Umgebung ist sonst inkompatibel):

- `npm run typecheck` (`tsc --noEmit`): fehlerfrei.
- `npm test` (vitest): 94 Dateien, 905 Tests bestanden — inklusive i18n-Parität de/en und „does not broadcast the cursor of a watcher“.
- `npm run build`: erfolgreich. `npm run size`: Shell 571,5 KB gzip (Budget 2 MB), Hintergrund-WASM 3,7 MB gzip (Budget 5 MB).
- `git diff --check`: sauber.
- Linkcheck über `PLAN.md` und `audit/konto-2026-12-13/report.md` (relative Ziele auf Existenz geprüft, HTTP-Links ausgenommen): keine toten Links.
- QuerChecks über alle geänderten ts/tsx-Dateien: kein `dangerouslySetInnerHTML`, kein `target="_blank"` ohne `rel`,
  keine `console.log`/`debugger`-Reste; `sessionStorage`-Zugriff im Backend-Panel abgesichert (unverändert).

Browsertests (Chromium, gegen `vite preview --port 4173` des frischen Builds bzw. eigene Server der Suiten; Pyodide/PyPI über CDN):

- `test/welcome.py`: alle Prüfungen bestanden — darunter die neuen zum Konto-Menü (sichtbar in der breiten Kopfleiste, Ablageort
  „Lokal auf diesem Gerät“, Autosave-Hinweis, „Gespeichert“-Quittung am Knopf nach „Jetzt speichern“, ZIP-Download aus dem Menü,
  mobil (390 px) nur Icon sichtbar).
- `test/preferences.py`: bestanden — Einstellungen bleibt letztes Element der Kopfleiste (`:last-child`).
- `test/embed.py`: alle Prüfungen bestanden — im Embed bleibt die Kopfleiste ohne Projekt-Chrome (kein „Projekt“/„Project“-Text).
- `test/smoke.py`: alle Prüfungen bestanden.
- `test/images.py`: alle 7 Prüfungen bestanden — deckt die vier Befunde aus `../bildauswahl-2026-12-12/nachpruefung.md` ab
  (0-Byte-Übernahme, leere Datei nach Abbruch, JPEG/PNG, Wartepunkte), die bereits in `a823450` behoben waren.
- `test/backend.py` (mit `PYTHON_FOR_TESTS=…/miniworlds-editor-backend/.venv/bin/python`, echtes Backend lokal auf 8199):
  alle Prüfungen bestanden — u. a. Abmelden über das Konto-Menü, „sign-out entry disappears after logout“, standalone ohne Abmelden-Eintrag.
