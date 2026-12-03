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

## P3 — erledigt am 3.12. (Commit `a7173e6`)

Rund zwei Stunden nach dem Audit wurde dessen damaliger Arbeitsbaum in **einem** Commit
(`fc0ea6d`) zusammengefasst und der Branch auf `feat/import-check-and-robustness` umbenannt; die
thematische Aufteilung ist damit hinfällig. Aus der P3-Liste sind die billigen Punkte umgesetzt:

- **`project.toml` ist nicht mehr still verloren:** Lässt sich die Datei nicht lesen, wird ihr Inhalt
  vor dem Neuschreiben als `project.toml.broken` gesichert ([settings.ts](../../src/project/settings.ts),
  Test in [runtime.test.ts](../../src/runtime/runtime.test.ts)). Erhalten bleiben auch weiterhin nur die
  bekannten Schlüssel — eigene Tabellen und Kommentare fallen beim nächsten Schreiben weg; das steht
  im Bericht als offener Punkt.
- **Keine vorgetäuschte Lint-Prüfung mehr:** Die 16 `eslint-disable`-Direktiven sind normale Kommentare,
  die den Grund nennen (schmale Abhängigkeiten, `any` an der Pyodide-Grenze). Ein echtes ESLint-Setup
  bleibt offen.
- **Doku nachgezogen:** neuer PLAN-Abschnitt samt Kopfdatum, `readOnly`/`apiVersion`/`capabilities` in
  den deutschen Tabellen von `docs/embed.md` (der englische Anhang widersprach „Nicht enthalten"),
  Pyodide-Version in `docs/electron.md`, Symbol-Anker statt Zeilennummern in `docs/klassen-split.md`.

Prüfung: `tsc --noEmit`, 745 Tests in 78 Dateien, `npm run build`, `npm run size` (SHELL 544,8 KB gzip).

## Inspector-Sprung (erledigt am 3.12., Commit `e87c3db`)

Die fünf Dateien einer anderen Sitzung (`WorldPanel.tsx`, `style.css`, `i18n/student.*`, `test/miniworlds.py`)
waren zunächst nicht committet: Der Test `selecting an actor does not move the world` schlug fehl, die
Leinwand sprang beim ersten Auswählen um 33 px nach oben (275,6 → 242,2). Ursache war der Test selbst — er maß,
bevor der Inspector eingehängt war, und verglich dann zwei verschiedene Layouts. Er wartet jetzt auf `.inspector`,
danach war die Änderung grün (`test/miniworlds.py`, `test/world.py`, `test/responsive.py`).

## P3 — Sicherheit

**Electron-CSP (erledigt).** Die beiden `http://127.0.0.1:*` / `http://localhost:*` in `connect-src` sind gestrichen
([server.mjs](../../electron/server.mjs)); die Seite läuft selbst auf `127.0.0.1:<port>`, `'self'` deckt das ab. Der
Test prüft jetzt, dass keine Lokal-Port-Wildcards mehr im Header stehen. Nicht geprüft: die Electron-Paketierung
selbst, hier läuft kein `electron:pack`.

**Relay und Nur-Lese-Verbindungen (nicht behebbar, Befund korrigiert).** Der Befund lautete, der Relay lasse
Nur-Lese-Verbindungen `ephemeral` senden und müsse das auf Awareness beschränken. Beim Umsetzen zeigte sich, dass
das **am Relay nicht geht**: Der Absender versiegelt die Nutzlast vollständig
([provider.ts](../../src/collab/provider.ts) `seal`), erst der Empfänger entschlüsselt und liest das Art-Byte
(`plain[0]`: Anwesenheit oder Konsolenausgabe). Für den Relay ist beides eine zufällig aussehende Bytefolge; eine
Prüfung dort wäre Kosmetik und kostete die Anwesenheitsanzeige (der Browser-Test `test/collab.py` zählte die
Lehrkraft nicht mehr). Die Änderung wurde zurückgenommen.

Was ein echter Fix bräuchte, steht damit fest: entweder ein **Art-Byte im Klartext** vor der versiegelten Nutzlast
plus Prüfung im Client, dass es zum Inhalt passt (Wire-Format-Änderung, beide Seiten), oder eine **Anwesenheit vom
Relay** selbst (Join/Leave als eigene Nachricht), sodass eine Nur-Lese-Verbindung ohne jedes `ephemeral` auskommt.
Beides ist mehr als ein P3 und bleibt offen. Der Befund bleibt also bestehen: ein Beobachter mit dem Nur-Lese-Link
kann unter seinem eigenen Namen gefälschte Cursor- und Konsolenzeilen einspielen — ohne Rechtegewinn und ohne
Datenabfluss, aber sichtbar für die Klasse.

## P3 — Prüfsummen beim Selbst-Hosting (erledigt am 3.12.)

`scripts/selfhost.mjs` hat die sechs Kern-Dateien von Pyodide und `pyodide-lock.json` ungeprüft übernommen: nur die
Pakete trugen eine Summe, und die steht im Lockfile — das selbst ohne Prüfung ankam. Ein Spiegel, ein Proxy oder ein
kompromittiertes CDN hätte also `pyodide.asm.wasm` austauschen können, ohne dass der Lauf etwas merkt.

Jetzt liegen die Summen im Repository ([pins.mjs](../../scripts/pins.mjs), [pyodide-pins.json](../../scripts/pyodide-pins.json)).
Fehlt ein Pin für die laufende `PYODIDE_VERSION`, bricht das Skript ab, statt eine ungeprüfte Datei auszuliefern; die
Pins gelten nur für die eingetragene Version, ein Versionswechsel erzwingt also neue Summen. `--update-pins` schreibt
sie nach einem bewussten Download neu (`docs/deploy.md`, Abschnitt Offline und Updates).

Prüfung: normaler Lauf nutzt die Pins; ein verfälschter Pin endet mit `pyodide.asm.wasm: checksum mismatch`, ein
fehlender Pin mit `no pinned checksum for Pyodide 0.29.5`; `scripts/pins.test.mjs` (3 Tests), `tsc --noEmit`,
748 Tests in 79 Dateien.

## P3 — Laufzeit und Oberfläche (erledigt am 3.12., je ein Commit)

- **Trace-Wrapper (P3-1).** `_record`/`_flush` sind jetzt an beiden Einstiegen abgesichert (`traced_call` und die
  Meldung selbst), damit ein Fehler in der Diagnose nicht als Fehler des Schülerprogramms erscheint. Auf dem Weg dahin
  zeigte sich ein Fehler im Testaufbau: miniworlds hält eine Welt pro Prozess, deshalb baute der dritte Test eine leere
  Welt — und der bestehende Test „off means no traffic“ bestand aus demselben Grund, ohne etwas zu prüfen. Ein
  `App.reset()`-Fixture behebt beides.
- **`asyncio.run` (P3-2).** Der Patch gilt nur noch für die Dauer eines Laufs; `stop()` und jedes Ende ohne offene
  Aufgabe geben das Original zurück.
- **`install()` (P3-3).** Jede Anforderung trägt eine ID, Worker und Seite geben sie zurück. Zwei Installationen
  derselben Anforderung teilen sich keinen Waiter und keinen 120-s-Timer mehr.
- **`bootedFor` (P3-4).** Ein für „neueste“ gestarteter Sprach-Worker wird behalten, wenn die gemeldete Version genau
  die angeforderte ist; vorher wurde ein intakter Worker samt erneutem Pyodide-Download verworfen.
- **`runWaiter` (P3-5).** Ein zweiter `run()`-Aufruf wartet, statt den Waiter des ersten zu übernehmen; die Zusage „ein
  Programm zur Zeit“ gilt damit auch außerhalb der Oberfläche.
- **Klassen umbenennen (P3-6).** Die Dateitexte werden nach dem Dialog neu gelesen (nach `saveAll`), damit Änderungen
  aus einem zweiten Tab nicht überschrieben werden.
- **`project.toml` (P3-7).** Schreiben aktualisiert nur noch die vier Schlüssel des Editors im vorhandenen Text:
  Kommentare, Reihenfolge und fremde Schlüssel/Tabellen bleiben. Nur ein nicht lesbares File wird weiterhin ersetzt
  (nach `project.toml.broken`).
- **Fokus beim Dialogschließen (P3-8).** Der Verlaufsdialog und ein vom nächsten Dialog abgelöster Dialog rufen
  `close()` vor dem Entfernen; der Fokus landet wieder auf dem auslösenden Knopf statt auf `<body>`.
- **Tab-Leiste (P3-9).** `aria-controls` auf ein echtes `tabpanel`, Beschriftung über den aktuellen Tab (bzw.
  „Verlauf“), und Pfeiltasten/Home/End wandern wie in den Menüs.
- **`docs/collab.md` (P3-12, Doku-Hälfte).** „Wer nur zusieht, sendet nichts.“ stimmte nicht: Code, Dateien und
  Schnappschüsse nimmt der Relay nur mit Schreibrecht an, Cursor und Konsolenzeilen einer Nur-Lese-Verbindung dagegen
  schon. Der Satz sagt das jetzt; der technische Fix bleibt offen (siehe P3 — Sicherheit).

Prüfung: `tsc --noEmit`, 760 Tests in 81 Dateien, `test/py` (48 bestanden, 13 übersprungen), `npm run build`, und im
Browser (chromium) `a11y`, `layout`, `smoke`, `responsive`, `history`, `split`, `welcome`, `folder`, `student`. Offen
bleiben `test/engine.py` (zwei Prüfungen zum Bedienfeld, die auch ohne diese Änderungen scheitern) und `test/student.py`
im ersten Anlauf (Zeitüberschreitung, im zweiten grün).
