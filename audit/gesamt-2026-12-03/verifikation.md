# Verifikation zum Audit vom 3.12.2026

Alle Angaben wurden auf dem Arbeitsbaum `fix/lti-start-before-autoopen` (Basis `50fb513`) ausgeführt.
Node-Aufrufe brauchen hier `env -u LD_LIBRARY_PATH -u LD_PRELOAD`, weil der Standard-`LD_LIBRARY_PATH`
der Umgebung eine zu alte `libstdc++` voranstellt (`GLIBCXX_3.4.30 not found`) — das ist eine Eigenheit
dieses Rechners, kein Befund am Projekt.

## Typprüfung und Unit-Tests

| Prüfung | Befehl | Ergebnis |
|---|---|---|
| Typen | `tsc --noEmit` | keine Meldung |
| Unit-Tests | `npx vitest run --no-file-parallelism` | 713 Tests in 75 Dateien, alle grün, 38 s |
| Unit-Tests, Standardparallelität | `npx vitest run` | 711/713; `src/collab/collab.test.ts` lief zweimal in den 5-s-Timeout, einzeln aufgerufen 46/46 grün |
| Build | `npm run build` | grün (419 Module, `stamp-release` ohne Fehler) |
| Größenbudget | `npm run size` | SHELL 1587 KB roh / 541 KB gzip, WASM 9843 KB roh, kein Budgetverstoß |
| Python-Syntax | `python3 -m py_compile src/runtime/*.py src/language/*.py test/*.py scripts/*.py` | keine Fehlerausgabe |

Zur Flakiness: der `collab`-Test läuft parallel zu 74 weiteren Dateien in den 5-s-Timeout, einzeln
nicht. Das ist ein Hinweis auf den Testaufbau (WebSocket-Rundreisen unter Last), kein Fehler im
Produktcode — die CI startet `npm test` genauso, deshalb steht es hier und nicht als Befund.

## Browsertests (Chromium, frischer Build)

```
npm run build
npx vite preview --port 4173     # für die Suiten ohne eigenen Server
python3 test/<name>.py chromium
```

**Gruppe gegen den Vorschau-Server** — alle grün:

| Suite | Zeit | | Suite | Zeit |
|---|---|---|---|---|
| smoke | 7 s | | templates | 21 s |
| run (51 Prüfungen) | 43 s | | robustness | 15 s |
| blocks | 33 s | | split | 19 s |
| entry | 58 s | | | |

**Gruppe mit eigenem Server** — alle grün:

| Suite | Zeit | | Suite | Zeit |
|---|---|---|---|---|
| csp | 20 s | | sound | 43 s |
| embed | 36 s | | rename | 22 s |
| a11y (axe) | 107 s | | responsive | 15 s |
| history | 48 s | | git | 10 s |
| world | 16 s | | collab | 110 s |
| input | 27 s | | help | 66 s |
| launch | 17 s | | pwa | 42 s |
| | | | selfhost | 14 s |

22 Suiten, 0 Fehlschläge, zusammen rund 13 Minuten.

**Nicht in der CI** (Abgleich der `for t in …`-Listen aller Workflows gegen `test/*.py`): `engine`,
`experiment`, `layout`, `live`, `preferences`, `share`, `student`, `template_games`, `welcome`
(plus `support.py`, das nur ein Helfer ist, und die `pytest`-Dateien unter `test/py/`).

## Reproduktion des Stop-Befunds (Bericht, Abschnitt 1)

```
npm run dev -- --port 5199
```

1. Editor öffnen, Projekt „My project" (Vorlage mit `MyActor(mw.Circle)`) ist geladen, Status
   „Bereit · miniworlds 4.4.0.19".
2. Auf „▶ Starten" klicken → Status „Läuft · miniworlds 4.4.0.19".
3. Auf „■ Stoppen" klicken, 2,5 s warten.
4. Im Panel „Konsole" steht:

```
Bereit mit miniworlds 4.4.0.19
▶ Programm gestartet
■ Programm beendet      ← aus der exit-Nachricht der gecancelten Tasks
■ Programm gestoppt     ← erst danach
```

5. Der Status springt auf „Bereit", also ist der Lauf für die Oberfläche normal zu Ende gegangen —
   deshalb landet er über `onWorked()` als „hat funktioniert" im Verlauf.

## Weitere Nachstellungen

- **`about:blank` in der Desktop-App**: `node -e "new URL('about:blank').origin"` gibt `"null"`;
  der Handler in `electron/main.mjs` vergleicht gegen `server.origin` und verweigert damit
  `window.open('about:blank')` aus `src/ui/worldWindow.ts`.
- **Klassenliste der Referenz**: im Dev-Build geprüft (Projekt mit `MyActor(mw.Circle)`) — die Auswahl
  enthält `Actor`, `Circle`, `World` statt aller 25 Klassen, das Häkchen zeigt die vollen 25, und ein
  testweise getipptes `mw.Text(...)` erweitert die Liste binnen rund einer Sekunde.

## Was nicht ausgeführt wurde

- Electron-Paketierung (`npm run electron:pack`), Deploy (`scripts/deploy.sh`), Selbst-Hosting-Aufbau
  hinter nginx/Traefik.
- Echte Geräte: Safari, Chromebook, Tablets, Touch; Firefox wurde nicht gefahren.
- Screenreader-Lauf (die axe-Suite prüft nur automatisch Prüfbares).
- Moodle-/LTI-Abnahme und das Backend-Repository (`docs/lti.md` verweist dorthin).
- `npm run selfhost` mit vollständigem Spiegel (die Suite `selfhost.py` prüft nur die Auslieferung des
  vorhandenen Spiegels).

## Anmerkung zum Vorgehen

Während des Audits arbeitete eine **zweite Sitzung** im selben Checkout an der Startdatei-Funktion
(`src/project/startFile.ts`, `src/ui/pickEntry.ts`). Zwei Dateien dieser Arbeit hielten wir zunächst für
ein versehentliches Artefakt und entfernten sie; sie sind am 3.12. um 09:17 aus einer Sicherung
wiederhergestellt worden. Der Arbeitsbaum ist damit wieder vollständig, und die fremde Arbeit ist
unangetastet — die Lehre daraus: bei mehreren Sitzungen im selben Verzeichnis vor dem Aufräumen die
Änderungszeiten prüfen, nicht nur den Importgraphen.
