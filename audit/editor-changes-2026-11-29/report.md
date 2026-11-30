# Audit der Änderungen vom 29.11.2026

Datum: 29.11.2026. Geprüft wurde der noch nicht committete Stand (Offline-Spiegelung, Electron-App,
Bastelwerkzeuge, Mixer-Positionen). Die Befunde 1 und 2 wurden reproduziert; die Korrekturen stehen in
[fixes.md](fixes.md), die Browser-Probe in [browser.mjs](browser.mjs).

**Ergebnis vor der Korrektur: nicht freigabereif.** Ein P1 blockierte den kompletten Offline-Start.

## 1. P1 — Offline-Start blieb hängen: micropip lud eine 404-Seite statt des Wheels

Fundstellen: [wheel.ts](../../src/runtime/wheel.ts), [worker.ts](../../src/runtime/worker.ts),
[language/worker.ts](../../src/language/worker.ts).

Reproduktion mit `npm run build:offline`, lokalem Server und blockierten externen Anfragen:
Die Statusleiste blieb bei „Python noch nicht geladen“. Der Hilfe-Worker meldete in der Konsole
`zipfile.BadZipFile: File is not a zip file` aus `micropip/wheelinfo.py`. Im Netzprotokoll standen
`/wheels/miniworlds-4.4.0.18-py3-none-any.whl` (erfolgreich) und danach
`/home/pyodide/miniworlds-4.4.0.18-py3-none-any.whl` (404).

Ursache: Der neue Offline-Helfer schrieb das Wheel ins Pyodide-Dateisystem und übergab micropip den Pfad
`/home/pyodide/…`. micropip 0.11 behandelt einen führenden Schrägstrich als URL und lädt ihn vom
Seitenursprung; die Antwort ist eine 404-Seite, kein ZIP. Beide Worker waren betroffen, der Welt-Worker
damit auch der eigentliche Programmstart.

Empfehlung: Die **aufgelöste URL** des gespiegelten Wheels an micropip geben (`deps=False`), nicht einen
Dateisystempfad. Der Helper muss das Wheel nicht selbst herunterladen.

## 2. P2 — mixer.stop() und Neustart ließen Positionszustand stehen

Fundstellen: [runner.py](../../src/runtime/runner.py) (`_positions`, `_remote_audio`, `reset_audio`).

Die neuen `get_pos`/`set_pos`-Methoden führten ein `_positions`-Wörterbuch ein. `pygame.mixer.stop()` und
`reset_audio()` löschten nur das ältere `_channels`-Wörterbuch. Nach `mixer.stop()` konnte `get_pos()`
daher eine alter Position melden; gleich blieb `get_busy()` schon vor dieser Änderung.

Empfehlung: Beide Wörterbücher gemeinsam leeren (eine `_stop_all_audio`-Hilfsfunktion) und auch in
`reset_audio()` löschen.

## 3. P3 — QR-Download-Anker war nicht im Dokument

Fundstelle: [ShareDialog.tsx](../../src/share/ShareDialog.tsx). Der erzeugte `<a download>` wurde ohne
Einfügen ins Dokument angeklickt; Firefox löst so keinen Download aus. Empfehlung: kurz anhängen,
anklicken, entfernen.

## Prüfungen und Grenzen

- `npm run typecheck`, 601 Vitest-Tests (danach 601, eine Teständerung), `npm run build:offline`
  (40 Versionen, 4.0.0.0–4.4.0.18), `npm run size` (Shell 512 KB gzip), `python3 -m py_compile` für
  `runner.py` und `test/sound.py`.
- Chromium gegen den gebauten Offline-Build mit geblockten externen Anfragen: Start in 4–7 s, Programmlauf,
  Versionsdialog, **0** externe Requests, keine Browserfehler. Ton-Menü schreibt `sounds/ping.wav` und fügt
  Code ein; `get_pos`/`set_pos` liefern 0 → 500 ms und 0 → 200 ms.
- Electron 45.5.0 installiert; lokaler Server (MIME, CSP, Pfadprüfung, `close()` ohne Hängen) per Unit-Test.
- Nicht geprüft: Electron-Fenster und Installer auf echten Geräten (auf dieser Maschine kein X-Server),
  Firefox/Safari/Chromebook, Moodle-Live-Launch mit einer Klasse, echte Lautsprecherausgabe,
  BildBearbeiten-Rundlauf im Browser.
