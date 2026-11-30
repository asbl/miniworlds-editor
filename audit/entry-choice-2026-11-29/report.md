# Audit: Startdatei wählen und Teilen-Link (29.–30.11.2026)

Datum: 30.11.2026. Geprüft wurde der noch nicht committete Stand der Funktion „Startdatei ohne main.py wählen“
(Editor) samt ihrer Folgeänderung am Teilen-Link (`#play=…`). Die Befunde 1–3 wurden behoben; die Korrekturen stehen
in [fixes.md](fixes.md), die Browser-Probe in [browser.mjs](browser.mjs).

**Ergebnis: freigabereif.** Drei P2-Befunde, alle behoben und nachgewiesen. Kein P1.

## 1. P2 — `updateSettings` konnte eine frisch gewählte Startdatei wieder überschreiben

Fundstelle: [useSettings.ts](../../src/ui/useSettings.ts) (vor der Korrektur).

`update` baute den neuen Zustand aus dem In-Memory-`settings`-State (`{ ...settings, ...patch }`). Ein Update
(Pakete, Version) vor Abschluss des asynchronen Ladens — oder unmittelbar nach einem Projektwechsel, bevor das neue
Projekt geladen ist — hätte mit den Defaults gemergt und damit `entry` wieder auf `main.py` gesetzt. Die
Wahl des Programmstarters wäre stillschweigend verloren gewesen. Derselbe Mechanismus konnte schon vorher
`miniworlds`/`packages` treffen; mit der neuen Startdatei wird der Schaden konkret.

Korrektur: `update` liest die Basis jetzt **zum Aufrufzeitpunkt frisch** aus `project.toml`/Speicher (`load()`),
statt sich auf State zu verlassen.

## 2. P2 — Der erste Fix wartete auf ein einmaliges Settings-Promise und fragte beim zweiten Start erneut

Fundstelle: [useProgram.ts](../../src/ui/useProgram.ts) (Zwischenstand des Audits).

Die ursprüngliche Korrektur zu „Start ohne geladene Settings“ ließ `run()` ein `settingsReady`-Promise abwarten,
das `useSettings` beim Mounten anlegte. Dieses Promise löst **mit den Werten vom Ladezeitpunkt**. Nachdem der
Dialog die Startdatei gewählt und gespeichert hatte, lieferte das Promise weiterhin `entry = main.py` — beim
nächsten Start erschien der Auswahldialog erneut. Im Browser reproduziert („choice is remembered“ schlug fehl),
per `setEntry` gespeichert war die Wahl korrekt.

Korrektur: `run()` liest die gespeicherten Settings zum **Laufzeitpunkt** frisch ein
(`freshSettings`, von `useSettings.load()`), statt ein einmaliges Promise abzuwarten. Damit sind beide Rennen
(Start vor Ladeende, Start nach einer Wahl) beseitigt; die Wahl liegt im Speicher, bevor sie gebraucht wird.

## 3. P2 — Die CI führte den neuen Browsertest nie aus

Fundstelle: [ci.yml](../../.github/workflows/ci.yml). `test/entry.py` war in keiner Testliste aufgeführt; die CI
wäre grün gewesen, ohne die Funktion je zu prüfen. Korrektur: `entry` in die Gruppe „Browser tests against the
preview server“ aufgenommen.

## Geprüft ohne Befund

- **Abwärtskompatibilität des Links:** Alte `#play=`-Links ohne `entry`-Feld laufen weiterhin `main.py`
  (Fallback im Decoder). Alte Editoren ignorieren das neue Feld; kein Versionssprung von `v: 1` nötig.
- **Link-Sicherheit:** `entry` wird mit `normalizePath` validiert (`../`-Pfade → `main.py`) und muss in den
  mitgelieferten Dateien existieren; sonst wird die „kaputter Link“-Seite gezeigt. Bildregeln (zurückgehaltene,
  bestätigte, Bibliotheksbilder) bleiben unverändert; `entry` ist immer eine `.py`-Datei, Bilder werden nie
  betroffen. (Unit-Tests in [payload.test.ts](../../src/share/payload.test.ts).)
- **„Im Editor öffnen“:** Kopien mit `project.toml` übernehmen die Startdatei aus dem Manifest; Kopien ohne
  Manifest (Ordnerimporte) bekommen die Wahl per `saveSettings` in den lokalen Speicher geschrieben. Nachgewiesen
  in der Browser-Probe („the copy starts without asking“).
- **Backend/Moodle:** Backend-Projekte führen immer eine `main.py` (`save.source`); keine Wechselwirkung mit der
  neuen Wahl. Der LTI-Launch nutzt weiterhin `entry` aus `project.toml` — konsistent mit dem Editor.
- **Minispiel-Ansicht (Auto-Reload):** Der Reload ruft `program.run()` auf; in einem Projekt ohne main.py könnte
  höchstens **ein** Dialog erscheinen, danach ist die Wahl gespeichert. Akzeptiert.
- **Einbettung (Moodle-iframe):** `setEntry` wird von `ProjectView` verdrahtet; die Wahl persistiert auch dort.
  Der Bericht für Lehrkräfte zeigt die echte Startdatei statt immer `main.py`.
- **i18n:** Neue Schlüssel in `de` und `en`, Paritätstest grün. Während der Prüfung wurden die i18n-Dateien
  extern um `launch.*`-Schlüssel ergänzt (parallele Bearbeitung); danach erneut grün, kein Konflikt.
- **Repo-Hygiene:** `npm i --no-save playwright-core` hat `package.json`/`package-lock.json` nicht verändert.
- `npm run typecheck`, 603 Vitest-Tests, `npm run build`, `npm run size` (Shell 512,7 KB gzip, im Budget),
  `python3 -m py_compile test/entry.py`.

## Bewusst nicht geändert

- Ein handgebastelter Link, dessen `entry` vom `project.toml` der Dateien abweicht: Die Spieleseite folgt dem
  Link, die Editor-Kopie dem Manifest. Nur durch manipulierte Links erreichbar, kein Datenverlust.
- Groß-/Kleinschreibung von `.py` bei der Kandidatenliste folgt dem vorhandenen Stil (`endsWith('.py')`); der
  Importpfad erkennt `.PY`-Dateien weiterhin (`.`-Match) — harmlos, da ein Kandidat nie verloren geht, solange
  es weitere `.py`-Dateien gibt.
- Firefox/Safari/Chromebook und der Moodle-Live-Launch mit einer Klasse bleiben ungeprüft (keine Geräte hier;
  wie im vorigen Audit). CI: Chromium.

## Verifikation nach den Korrekturen

- `npm run typecheck`, `npm test` (70 Dateien, **603/603**), `npm run build`, `npm run size`.
- Chromium gegen `npx vite preview --port 4173` ([browser.mjs](browser.mjs)): **16/16 Prüfungen** bestanden —
  Auswahldialog (beide Dateien, Abbrechen ohne Lauf), Lauf der gewählten Datei, Wahl gemerkt und gespeichert,
  Teilen-Link spielt `start.py` auf der Spieleseite, Editor-Kopie startet ohne Rückfrage, Ein-Datei-Fall ohne
  Dialog, keine Seitenfehler.
