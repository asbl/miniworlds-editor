# Audit des Gesamtstands

Datum: 3.12.2026. Geprüft wurde der komplette Arbeitsbaum auf Branch `fix/lti-start-before-autoopen`
(64 geänderte oder neue Dateien gegenüber `50fb513`, rund 32 000 Zeilen TypeScript/TSX, 7 700 Zeilen
Python). Vorgehen: alle automatisierbaren Prüfungen selbst ausgeführt (siehe
[verifikation.md](verifikation.md)), dazu vier getrennte Lesedurchgänge über Laufzeit, Oberfläche,
Sicherheit und Konsistenz. Jeder Befund unten ist am Code oder im Browser belegt; was nur am Code
belegt ist, steht dabei.

## Ergebnis

**Kein P1.** Build, Typprüfung und alle Tests sind grün, die 22 Browsersuiten laufen durch, und es
gibt keine gefundene Stelle, an der Nutzerarbeit verloren geht oder fremder Code Rechte bekommt.

**7 P2, 13 P3 im Code und acht Punkte zu Doku und Hygiene.** Die P2 sind Fehler, die im Betrieb sichtbar sind oder eine Zusage brechen — der
wichtigste ist der Stop, der als „beendet" verbucht wird (im Browser reproduziert, unten Abschnitt 1).
Alle P2 sind klein und je für sich in unter einer Stunde zu beheben.

Freigabe: der Stand ist **freigabereif, sobald die P2 durch sind**. Für eine Veröffentlichung ohne
diesen Schritt spricht nichts Zwingendes, aber der Verlauf merkt sich abgebrochene Läufe als
„hat funktioniert", und das ist genau die Funktion, die Schülern nach einem Fehler helfen soll.

## P2 — Fehler mit sichtbarer Wirkung

### 1. Ein Stop wird als „Programm beendet" verbucht (reproduziert)

Fundstellen: [runner.py:562](../../src/runtime/runner.py), [runner.ts:295](../../src/runtime/runner.ts),
[useProgram.ts:138](../../src/ui/useProgram.ts)

Beim Stoppen cancelt `stop()` die Programm-Tasks. Deren Done-Callback `_on_done` meldet daraufhin
`exit`, und zwar **vor** der `stopped`-Nachricht des Workers. Der `exit`-Handler kennt die Phase
`stopping` nicht, protokolliert „fertig" und löst den Lauf mit `stopped: false` auf — die spätere
`stopped`-Nachricht findet keinen Waiter mehr.

Im Browser nachgestellt: Start, dann Stop, danach steht in der Konsole des Editors

```
▶ Programm gestartet
■ Programm beendet
■ Programm gestoppt
```

Wirkung: `useProgram.ts:139` ruft für einen abgebrochenen Lauf `onWorked()`, der Verlauf merkt ihn als
„hat funktioniert" (Grundlage von „läuft wieder wie vor einer Minute"), und die im Stop noch
geänderten Dateien der `stopped`-Nachricht werden nicht mehr angewendet. Die Tests decken das nicht
ab, weil sie `stopped` direkt aus einem Fake-Worker schicken ([runner.test.ts:122](../../src/runtime/runner.test.ts)).

Vorschlag: im `exit`-Handler bei `phase === 'stopping'` den Lauf nicht auflösen und nicht als beendet
protokollieren; `stopped` bleibt die einzige Quelle für das Ergebnis. Dazu ein Test, der `exit` vor
`stopped` schickt.

### 2. Tasks, die nach dem Start entstehen, werden beim Stop nicht abgebrochen

Fundstelle: [runner.py:594](../../src/runtime/runner.py), [:609](../../src/runtime/runner.py), [:732](../../src/runtime/runner.py)

`_tasks` wird genau einmal gefüllt, direkt nach `runpy.run_path`. Gleichzeitig biegt der Runner
`asyncio.run` auf `ensure_future` um, damit ein `asyncio.run(...)` aus einem Event-Callback
überhaupt läuft — ein solcher Task steht in `_tasks` nicht. `stop()` cancelt nur `_tasks`, räumt
danach aber `sys.modules` und ruft `App.reset()`. Der Task läuft also in den nächsten Lauf hinein,
mit halb abgeräumten Modulen.

Vorschlag: `stop()` soll `asyncio.all_tasks()` neu auswerten statt der Momentaufnahme, und neue Tasks
über `loop.set_task_factory` registrieren, damit `_first_error`/`_on_done` sie sehen.

### 3. „Alle ersetzen" schreibt ohne Sicherung, und das Editor-Undo ist danach weg

Fundstellen: [SearchPanel.tsx:60](../../src/ui/SearchPanel.tsx), [search.ts:108](../../src/project/search.ts),
[session.ts:246](../../src/ui/session.ts)

`replaceAll` schreibt direkt ins Dateisystem. Anders als Löschen
([useFileOps.ts:126](../../src/ui/project/useFileOps.ts)) oder Umbenennen
([useRenameClass.ts:57](../../src/ui/project/useRenameClass.ts)) legt es **keinen** Schnappschuss an,
und `session.reload(path)` ruft `surface.forget(path)`, das den Undo-Verlauf der Datei löscht. Ein zu
großzügiger regulärer Ausdruck ersetzt damit projektweit und lässt sich nur noch über den
zeitgesteuerten Verlauf zurückholen (bis zu drei Minuten alt).

Vorschlag: vor `replaceInProject` ein `record('before-replace')` und den Grund im Verlaufsdialog
benennen.

### 4. Ein zweiter Dialog verdrängt den ersten, dessen Promise bleibt offen

Fundstelle: [dialogs.tsx:63](../../src/ui/dialogs.tsx)

`openDialog` setzt den laufenden Dialog ohne Warteschlange neu; der `resolve` des verdrängten Dialogs
wird nie aufgerufen. Automatisch ausgelöste Dialoge gibt es: die Abmeldung per Timer
([BackendPanel.tsx:127](../../src/backend/BackendPanel.tsx)) kann eine offene Rückfrage ersetzen,
etwa beim Löschen einer Datei. Der `await`-Strang der Aktion hängt dann dauerhaft, und der Nutzer
beantwortet sichtbar eine andere Frage als die, auf die der Code wartet.

Vorschlag: Dialoge in eine Warteschlange stellen oder vor dem Ersetzen `resolve(null)` aufrufen.

### 5. Einladung mit Schreibschlüssel und Raumgeheimnis bleibt dauerhaft im localStorage

Fundstellen: [storage.ts:16](../../src/collab/storage.ts), [shared.ts:46](../../src/collab/shared.ts),
[App.tsx:253](../../src/ui/App.tsx), [:313](../../src/ui/App.tsx)

Gespeichert wird je Projekt `serializeInvite(invite)`, also Raum, Schreibschlüssel, Leseschlüssel und
das AES-Geheimnis des Raums. Beim Öffnen des Projekts verbindet der Editor damit automatisch neu, im
Hintergrund. Das ist bewusst so gebaut (Kommentar an `:252`: „a project that was shared when it was
closed joins its room again") und wird von `stopCollab()` auch wieder gelöscht — aber nur, wenn man
„Gemeinsam arbeiten beenden" benutzt. Auf einem geteilten Schulrechner kann die nächste Person im
selben Browserprofil mit dem Schreibschlüssel des Vorgängers in den Raum.

Vorschlag: Einladung nur in `sessionStorage` halten oder das Wiederverbinden an eine Bestätigung
binden; das Geheimnis beim Speichern weglassen und nur aus dem Link übernehmen.

### 6. Neun Browsersuiten laufen in keiner CI, das README behauptet „alle"

Fundstellen: [README.md:24](../../README.md), [ci.yml:46](../../.github/workflows/ci.yml)

Aus den Workflows aufgerufen werden 27 Suiten. Nicht in der CI: `engine`, `experiment`, `layout`,
`live`, `preferences`, `share`, `student`, `template_games`, `welcome`. Darunter ist `test/engine.py`,
also genau die Suite für Spur, Live-Zahlen, Ereignisse und **die API-Referenz** — der Bereich, an dem
zuletzt gearbeitet wurde und deren Test im Arbeitsbaum mitgeändert ist. Die Python-Tests unter
`test/py/` laufen ebenfalls in keinem Workflow.

Zusätzlich heißt der zweite Schritt „Browser tests with their own servers", führt aber neun Suiten
aus, die den Vorschau-Server aus dem ersten Schritt brauchen — die Namen versprechen etwas anderes
als der Inhalt.

Vorschlag: die sieben regulären Suiten in den ersten Schritt aufnehmen und die Schrittnamen
richtigstellen; oder das README ehrlich fassen.

### 7. Die Desktop-App verweigert `about:blank` — „Welt in eigenem Fenster" und das Lehrer-Popup gehen dort nicht

Fundstellen: [main.mjs:22](../../electron/main.mjs), [worldWindow.ts:25](../../src/ui/worldWindow.ts),
[offer.ts:20](../../src/backend/offer.ts)

Der Fenster-Handler erlaubt nur URLs, deren `origin` dem lokalen Server entspricht. Für `about:blank`
ist `new URL('about:blank').origin === 'null'` (geprüft), und auf `https?://` passt es auch nicht — der
Handler verweigert. `openWorldWindow` bekommt `null` und die Welt lässt sich in der Desktop-App nicht
in ein eigenes Fenster legen; derselbe Handler schickt das Lehrer-Popup in den Systembrowser, sodass
das erwartete Fenster-Handle unbrauchbar ist. Der Kommentar darüber („same-origin popups keep 'world
in its own window' working") beschreibt das Gegenteil des tatsächlichen Verhaltens.

Vorschlag: `about:blank` ausdrücklich erlauben (leeres Ziel, kein Schema), Kommentar anpassen, und
einen Electron-Test dafür ergänzen.

## P3 — Kleinere Fehler

1. **Trace-Wrapper ohne Schutz.** [trace.py:150](../../src/runtime/trace.py): `_record`/`_flush` laufen
   ohne `try/except` in der Dispatch-Kette; ein Fehler in der Diagnose wird dem Programm des Schülers
   zugerechnet. `traced_handle` in derselben Datei macht es richtig vor.
2. **`asyncio.run` wird global und nie zurückgesetzt.** [runner.py:595](../../src/runtime/runner.py):
   der Patch bleibt für die Lebensdauer des Workers, ändert die Semantik (Rückgabe ist ein Task) und
   Ausnahmen in solchen Coroutinen erscheinen nirgends.
3. **`install()` ist nach dem Anforderungs-String benannt.** [runner.ts:402](../../src/runtime/runner.ts):
   ein zweiter Aufruf mit derselben Anforderung überschreibt Waiter und 120-s-Timer; der erste hängt,
   der alte Timer kann später einen gesunden Worker abräumen.
4. **`bootedFor` bleibt nach dem „neuesten" Boot auf `null`.**
   [service.ts:166](../../src/language/service.ts): ein weiteres `ensure()` mit der installierten
   Version wirft den intakten Worker weg und lädt Pyodide samt miniworlds neu.
5. **Parallele `run()`-Aufrufe überschreiben den einzigen `runWaiter`.**
   [runner.ts:350](../../src/runtime/runner.ts): der erste Promise wird nie aufgelöst. Über die
   Oberfläche kaum erreichbar (dort sperrt `launching` in
   [useProgram.ts:103](../../src/ui/useProgram.ts)), aber die Zusage „ein Programm zur Zeit" steht
   nur in der UI.
6. **Klassen-Umbenennen schreibt vor dem Dialog gelesene Texte zurück.**
   [useRenameClass.ts:34](../../src/ui/project/useRenameClass.ts): Änderungen aus der Dialogzeit
   (zweiter Tab, gemeinsames Projekt) gehen verloren. Der Verlaufsschnappschuss davor mildert es.
7. **`project.toml` wird bei Lesefehlern ersatzlos neu geschrieben.**
   [settings.ts:69](../../src/project/settings.ts): ein Tippfehler in der Datei und der nächste
   Einstellungswechsel überschreibt sie mit den Vorgaben; unbekannte Schlüssel und Kommentare fallen
   ohnehin weg.
8. **Der Tastaturfokus geht beim Schließen der Dialoge verloren.**
   [dialogs.tsx:101](../../src/ui/dialogs.tsx), [HistoryDialog.tsx:32](../../src/history/HistoryDialog.tsx):
   der Dialog wird aus dem DOM entfernt, statt `close()` zu rufen; der Fokus landet auf `<body>`
   ([ContextMenu.tsx:47](../../src/ui/ContextMenu.tsx) zeigt, wie es richtig geht).
9. **Tab-Leisten ohne `aria-controls` und ohne Pfeiltasten.**
   [Sidebar.tsx:62](../../src/ui/project/Sidebar.tsx): das ARIA-Muster für Tabs ist nur halb umgesetzt,
   und der Verlauf ist erreichbar, ohne dass ein Tab als ausgewählt markiert ist.
10. **CSP der Desktop-App erlaubt beliebige lokale Ports.** [server.mjs:9](../../electron/server.mjs):
    `http://127.0.0.1:*` und `http://localhost:*` sind neben `'self'` nicht nötig und öffnen Python im
    Worker einen Kanal zu jedem lokalen Dienst.
11. **Der Offline-Spiegel prüft die Kern-Dateien nicht.** [selfhost.mjs:54](../../scripts/selfhost.mjs):
    `pyodide-lock.json` und die sechs Kern-Dateien werden ohne Prüfsumme übernommen, obwohl das Lock
    File die Prüfsummen für alle Pakete liefert.
12. **Der Relay lässt Nur-Lese-Verbindungen `ephemeral` senden.**
    [relay.mjs:218](../../deploy/collab/relay.mjs): Schreibrechte werden für Daten und Schnappschüsse
    sauber geprüft, für Cursor und Konsolenzeilen nicht. Ein Beobachter kann damit gefälschte
    Konsolenzeilen und Cursornamen einspielen; `docs/collab.md` („Wer nur zusieht, sendet nichts.")
    stimmt nicht.
13. **Ein Spiel-Link entscheidet über fremde Pakete.** [payload.ts:197](../../src/share/payload.ts):
    bis zu 20 freie Requirement-Strings werden beim Öffnen ungefragt von PyPI geholt; geprüft wird nur
    die Länge, nicht das Muster. Die Grenze ist hier die Transparenz, nicht die Ausführung — das Spiel
    selbst läuft ohnehin als Python im Worker.

## P3 — Doku und Hygiene

- **`PLAN.md` ist für den halben Arbeitsbaum nicht nachgezogen.** Für Fehlergrenzen (`ErrorBoundary`,
  `globalErrors`), die Verlaufs-Sperre (`exclusiveFs`, `LockedFs`), die ZIP-Rettung und die
  Referenz-Übersetzung gibt es keinen Absatz, obwohl `PLAN.md` die Chronik des Projekts ist. Der Kopf
  sagt weiter „Stand v4, 2026-11-17", in der Datei stehen Abschnitte bis 2026-12-02.
- **`docs/embed.md` widerspricht sich.** Zeile 80 zählt „schreibgeschützte Dateien" zu „Nicht
  enthalten", Zeilen 84–89 beschreiben `readOnly: true` als umgesetzt — was auch stimmt
  ([protocol.ts:25](../../src/embed/protocol.ts)). Die Felder `readOnly`, `apiVersion` und
  `capabilities` fehlen in der deutschen Tabelle.
- **Anker in `docs/klassen-split.md` sind verrutscht**: `projectOps.ts:135/155/195` zeigen auf
  Interfaces und Dialoge statt auf die Importe (heute 232/253/293), `App.tsx:584` auf eine andere
  Stelle als das gemeinte Menü.
- **`docs/electron.md` nennt Pyodide 0.29.3**, [config.ts:2](../../src/runtime/config.ts) steht auf
  0.29.5.
- **16 `eslint-disable`-Kommentare ohne ESLint.** Im Repo gibt es keine ESLint-Konfiguration und kein
  Lint-Skript; die Direktiven suggerieren eine Prüfung, die nie läuft.
- **`docs.de.ts` behauptet „Generated", hat aber keinen Generator.** Die Zuordnung ist ein exakter
  String-Vergleich ([apiIndex.ts:38](../../src/api/apiIndex.ts)); ändert die Engine ihren Wortlaut,
  fällt die Übersetzung still auf Englisch zurück, ohne dass es jemand merkt.
- **Doppelte Helfer:** `sameFiles` in [history.ts:236](../../src/history/history.ts) und
  [service.ts:32](../../src/language/service.ts), `safeStorage` in
  [guides.ts:31](../../src/miniworlds/guides.ts) und [firstRun.ts:20](../../src/ui/welcome/firstRun.ts);
  zwei verschiedene Hashes heißen beide `hashText`.
- **89 von 213 Modulen unter `src/` haben keinen Pfad zu einem Test** (rund 10 000 Zeilen). Die
  größten: `App.tsx` (918), `imageLibrary.ts` (534), `ProjectView.tsx` (530), `worldPanel.tsx` (451),
  `editorHost.ts` (438). Ein Teil davon ist über die Browsertests abgedeckt, `App.tsx` und
  `editorHost.ts` sind es nur dort.

## Unauffällig geprüft

- **Keine XSS-Senke.** Die beiden `dangerouslySetInnerHTML` bekommen ausschließlich `qrSvg(qr)`, das
  nur Zahlen aus einem `boolean[][]` einsetzt; `innerHTML`, `document.write`, `eval` und
  `new Function` kommen in `src/` nicht vor.
- **Die Einbettung ist standardmäßig zu** und prüft Absenderfenster und Origin; Daten gehen nur an
  den Origin des letzten gültigen Absenders, nie an `"*"`. Das Lehrer-Popup prüft Origin und
  Fenster-Handle.
- **Pfad-Ausbrüche sind an allen Einlässen abgefangen**: ZIP-Import, Ordner-Import, OPFS-Normalisierung
  und der Collab-Raum, der Dateien einspeist.
- **Kein Dialog kann den Editor einsperren** (Escape überall behandelt), und der Autosave verliert bei
  Schreibfehlern nichts: er wiederholt, warnt und bietet ein Notfall-ZIP an.
- **Der Verlauf ist mehrfach-tab-fest** (gemeinsamer Lock, Prüfung gegen den Hash, Sicherung vor jeder
  Wiederherstellung); in der Lock-Schicht ist kein verschachteltes Anfordern desselben Namens zu finden.
- **i18n ist symmetrisch** (934 Schlüssel, keine Lücken zwischen de und en), keine `TODO`/`FIXME` in
  `src/`, keine `console.log`, `any` nur an vier Pyodide-Grenzen, `strict` und
  `noUncheckedIndexedAccess` aktiv.

## Was offen bleibt

Echte Geräte (Safari, Chromebook, Tablet), die Moodle-Abnahme, das Backend-Repository und die
Electron-Paketierung konnte ich nicht prüfen; ebenso wenig einen Screenreader-Lauf. Details und die
Befehle hinter den Zahlen stehen in [verifikation.md](verifikation.md).

## Empfehlung

1. Befund 1 (Stop) und 2 (Tasks) zusammen beheben — beide sitzen in `stop()`/`_on_done`, ein Test
   deckt beide ab.
2. Befund 3 (Alle ersetzen) und 4 (Dialoge) sind je eine Handvoll Zeilen und verhindern stillen
   Arbeitsverlust.
3. Befund 6 (CI) kostet eine Zeile pro Suite und ist die billigste Absicherung gegen alles andere.
4. Die P3 in einem Durchgang: erst die Laufzeit (1–4), dann Doku und Hygiene, zuletzt die Abdeckung.
