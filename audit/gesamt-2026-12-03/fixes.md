# Korrekturen zum Audit vom 3.12.2026

Alle sieben P2-Befunde aus [report.md](report.md) sind behoben. Die P3 sind unangetastet geblieben.

## 1 + 2 — Stop und Tasks

[runner.py](../../src/runtime/runner.py): `stop()` setzt `_stopping`, sammelt die Tasks mit
`asyncio.all_tasks()` **neu** ein (nicht mehr die Momentaufnahme vom Start) und gibt das Flag am Ende
wieder frei. `_on_done` meldet kein `exit` mehr, solange gestoppt wird; `_exit_sent` sorgt dafür, dass
ein Lauf trotz mehrerer beobachteter Tasks nur eine Ende-Meldung erzeugt. Der `asyncio.run`-Ersatz ist
jetzt `_schedule`: er hängt den Task in `_tasks` und an `_on_done`, damit sein Ende und seine Ausnahmen
gesehen werden.

[runner.ts](../../src/runtime/runner.ts): ein `exit` in der Phase `stopping` löst den Lauf nicht mehr
auf und protokolliert kein „beendet"; ein echter Fehler wird weiterhin als `stderr` gezeigt. Ergebnis
und Dateien kommen ausschließlich aus `stopped`.

Nachweis: neuer Test `does not report a stop as a finished run when the tasks end first` in
[runner.test.ts](../../src/runtime/runner.test.ts). Ohne die Korrektur schlägt er fehl
(`expected 'ready' to be 'stopping'`), mit ihr läuft er durch. Im Browser nachgestellt: Start, dann
Stop — die Konsole zeigt jetzt nur noch

```
▶ Programm gestartet
■ Programm gestoppt
```

## 3 — „Alle ersetzen" sichert vorher

[history.ts](../../src/history/history.ts): neuer Grund `before-replace`. [SearchPanel.tsx](../../src/ui/SearchPanel.tsx)
ruft `record('before-replace')` vor `replaceInProject`, [Sidebar.tsx](../../src/ui/project/Sidebar.tsx)
reicht `historyApi.record` hinein. Der Bestätigungsdialog sagt es vorher an („Vorher wird ein Stand im
Verlauf gemerkt …", `search.replaceHint` in beiden Sprachen).

## 4 — Dialoge warten aufeinander

[dialogs.tsx](../../src/ui/dialogs.tsx): `openDialog` hängt eine zweite Frage in eine Warteschlange,
statt die erste zu verdrängen; nach dem Schließen rückt die nächste nach. Beim Abbau der Host-Komponente
werden alle offenen und wartenden Dialoge mit `null` aufgelöst, damit kein `await` hängen bleibt.
Nebenbei ruft `finish` jetzt `dialog.close()` — der Fokus geht damit an das auslösende Bedienelement
zurück (der P3-Punkt aus dem Bericht, gleiche Stelle).

## 5 — Collab-Einladung nur für die Sitzung

[storage.ts](../../src/collab/storage.ts) legt die Einladung in `sessionStorage` ab statt in
`localStorage`: Ein Neuladen verbindet weiter automatisch, nach dem Schließen des Browsers nicht mehr.
Der Name der Person bleibt, wo er war. `docs/collab.md` beschreibt das neue Verhalten samt Grund.
[project.test.ts](../../src/collab/project.test.ts) stubbt beide Speicher.

## 6 — Browsertests in der CI

[ci.yml](../../.github/workflows/ci.yml): Der Schritt gegen den Vorschau-Server führt jetzt 24 Suiten
aus (vorher 10 — neu unter anderem `engine`, `experiment`, `layout`, `share`, `student`, `welcome`,
`preferences`), der zweite Schritt heißt „Browser tests that start their own web server" und enthält
nur noch die acht Suiten, die wirklich einen eigenen Server starten (`engine`, `preferences`, `pwa`,
`embed`, `selfhost`, `csp`, `git`, `collab`). Beide Schritte warten aktiv auf Port 4173 (`curl`-Schleife
statt `sleep 3`) und beenden ihren Server wieder; der Speicher-Schritt startet sich seinen Server selbst,
statt sich auf einen Prozess aus einem früheren Schritt zu verlassen.

[README.md](../../README.md) sagt jetzt, was die CI wirklich fährt, und nennt die drei Ausnahmen:
`test/live.py` (prüft eine veröffentlichte Seite), `test/template_games.py` (braucht einen
miniworlds-Checkout), `test/backend.py` (läuft im Backend-Workflow).

## 7 — `about:blank` in der Desktop-App

[main.mjs](../../electron/main.mjs): Der Fenster-Handler erlaubt `about:blank` vor der Origin-Prüfung.
Damit funktioniert „Welt in eigenem Fenster" wieder, das `window.open('about:blank')` benutzt und dessen
Origin `null` ist. Der Kommentar sagt jetzt, warum. Nicht geprüft: das Electron-Paket selbst — hier
lief kein `electron:pack`, die Änderung ist nur am Code belegt.

## Prüfung

| Prüfung | Ergebnis |
|---|---|
| `tsc --noEmit` | sauber |
| `vitest` (gesamter Baum, einfädig) | 738 Tests in 78 Dateien, alle grün |
| `python3 -m py_compile src/runtime/runner.py` | sauber |
| `npm run build` | grün |
| Browsersuiten `smoke`, `run`, `history`, `entry` | alle grün |
| Stop im Browser | nur noch „Programm gestoppt", kein „Programm beendet" |

Nicht gefahren: die Electron-Paketierung, `npm run size` nach den Änderungen (die Bündelgröße ändert
sich nur um wenige Zeilen) und die übrigen Browsersuiten — sie berühren die geänderten Pfade nicht.
