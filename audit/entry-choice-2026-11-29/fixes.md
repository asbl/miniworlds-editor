# Korrekturen zum Audit (30.11.2026)

Die drei Befunde aus [report.md](report.md) sind behoben. Die Browser-Probe [browser.mjs](browser.mjs) liegt als
Nachweis bei (16/16 Prüfungen, Chromium gegen `npx vite preview --port 4173`).

## 1. `useSettings.update` merged in frisch gelesene Settings

`useSettings` liest in `update()` die gespeicherten Settings zum Aufrufzeitpunkt neu
(`loadSettings`/`DEFAULT_SETTINGS` für leere Projekte) und merged den Patch darauf. Ein Update direkt nach dem
Öffnen des Projekts kann damit weder die gewählte Startdatei noch Version/Pakete mit Defaults überschreiben.
Die Funktion wird als `load` auch nach außen gegeben (siehe 2).

## 2. `run()` liest die Startdatei zum Laufzeitpunkt statt aus einem einmaligen Promise

`useProgram` bekommt `freshSettings` (= `useSettings.load`). `run()` liest die gespeicherten Settings unmittelbar
vor der Entscheidung über die Startdatei ein und nutzt sie auch für die Laufzeitkonfiguration. Der erste
Zwischenstand des Audits (ein `settingsReady`-Promise vom Mountzeitpunkt) wurde verworfen: Er löste mit den Werten
vom Ladezeitpunkt auf, ignorierte die inzwischen gespeicherte Wahl und ließ den Auswahldialog beim zweiten Start
erneut erscheinen (im Browser reproduziert und per Probe belegt, dass es weg ist).

## 3. `test/entry.py` läuft in der CI

`entry` ist in die Gruppe „Browser tests against the preview server“ der
[.github/workflows/ci.yml](../../.github/workflows/ci.yml) aufgenommen (neben `blocks`, `smoke`, `run`,
`miniworlds`, `templates`, `assist`).

## Verifikation

- `npm run typecheck`, Vitest (603 Tests, 70 Dateien), `npm run build`, `npm run size`
  (Shell 512,7 KB gzip, im Budget), `python3 -m py_compile test/entry.py`.
- `node audit/entry-choice-2026-11-29/browser.mjs` (mit lokal installiertem `playwright-core`, vorher
  `npm run build` und `npx vite preview --port 4173`): alle 16 Prüfungen bestehen, einschließlich
  „choice is remembered: no dialog, same file again“, „the copy starts without asking“ und „keine Seitenfehler“.

Weiter offen bleibt, was echte Geräte oder Zugänge braucht (Firefox/Safari/Chromebook, Moodle-Live-Launch,
Electron-Pakete); siehe „Bewusst nicht geändert“ in [report.md](report.md).
