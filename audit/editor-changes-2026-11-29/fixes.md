# Korrekturen zum Audit vom 29.11.2026

Die drei Befunde sind behoben. Die Browser-Probe [browser.mjs](browser.mjs) liegt als Nachweis bei.
Ein zweiter Durchgang fand zwei weitere Punkte; siehe [second-pass.md](second-pass.md).

## Offline-Wheel-Install

`engineSpec()` gibt jetzt die gegen den Index aufgelöste **Wheel-URL** zurück mit `deps=False`; es wird kein
Wheel mehr ins Pyodide-Dateisystem geschrieben. Sowohl der Welt-Worker als auch der Hilfe-Worker übergeben
die URL direkt an micropip, das sie selbst lädt. Der Test prüft jetzt die URL statt eines Dateisystempfads.

Nach der Korrektur: Start in 4–7 s ohne jeden externen Request, Programmlauf aus dem gespiegelten Wheel,
Versionsdialog mit allen 40 Versionen, keine Browserfehler. Vorher: dauerhaft „Python noch nicht geladen“,
`BadZipFile`, Anfrage an `/home/pyodide/…`.

## Audio-Zustand

`mixer.stop()` ruft nun `_stop_all_audio()` auf, das `_channels` und `_positions` leert; `reset_audio()`
löscht beide Wörterbücher. Damit melden `get_busy()` und `get_pos()` nach Stopp oder Neustart nichts
Veraltetes mehr.

## QR-Download

Der Download-Anker wird für den Klick kurz ins Dokument eingehängt und danach entfernt.

## Verifikation

- `npm run typecheck`, Vitest (601 Tests, 70 Dateien), `npm run build:offline`, `npm run size`.
- `node audit/editor-changes-2026-11-29/browser.mjs` (mit lokal installiertem `playwright-core`):
  Start, Lauf, Versionsliste und „keine externen Anfragen“ bestehen.
- Zusätzliche Browser-Probe: Soundmenü erzeugt `sounds/ping.wav` samt Codezeile; die Positionen
  `POS-BEFORE 0`, `POS-AFTER 500`, `MUSIC-BEFORE 0`, `MUSIC-AFTER 200` erscheinen in der Konsole.
- `python3 -m py_compile src/runtime/runner.py test/sound.py`.

Weiter offen bleibt alles, was echte Geräte oder Zugänge braucht (Electron-Pakete, Safari/Chromebook,
Moodle-Abnahme); siehe [report.md](report.md).
