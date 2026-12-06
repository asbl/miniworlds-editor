# Audit des Gesamtstands

Datum: 6.12.2026. Geprüft wurde `origin/main` auf `a096112` (Merge von PR #20), Branch
`audit/gesamt-2026-12-06`. Seit dem letzten Gesamt-Audit vom 3.12. ([gesamt-2026-12-03](../gesamt-2026-12-03/report.md))
kamen 45 Commits dazu, im Code vor allem: Lauf und Stop aus der einbettenden Seite (`src/embed/run.ts`),
Fehlerkarte mit übersetzten Titeln und Handbuch-Links, Welt-Schublade (`WorldDrawer.tsx`), Experimentiermodus,
Referenz-Generator, Abmelden in der Kopfleiste.

Vorgehen: alle automatisierbaren Prüfungen selbst ausgeführt (siehe [verifikation.md](verifikation.md)), dazu
Lesedurchgänge über die neuen Teile (Embed, Fehlerhilfe, Konsole, Schublade, Controller, Runner) und quer über
den ganzen Code nach typischen Fehlerklassen (rohes HTML, `target="_blank"` ohne `rel`, ungeschützter
Storage-Zugriff, doppelte Helfer, tote Links in der Doku). Offene Punkte aus den Audits vom 3. und 4.12. wurden
erneut geprüft.

## Ergebnis

**Kein P1.** Typprüfung, 838 Unit-Tests und Build waren vor den Änderungen grün, Größe im Budget.

**Gefunden und behoben: 4 P2, 3 P3, dazu Doku und Aufräumarbeiten.** Drei der P2 standen schon als Backlog im
Audit vom 4.12., einer ist neu und war der wichtigste: Der häufigste Anfängerfehler `if x = 5:` bekam nur die
allgemeine Karte „Syntaxfehler“.

## P2 — behoben

### 1. `if x = 5:` wurde nicht als „= statt ==“ erkannt (neu)

Python 3.13 meldet `invalid syntax. Maybe you meant '==' or ':=' instead of '='?`. Das Muster in
[explain.ts](../../src/runtime/explain.ts) kannte nur `'==' instead of '='`, und weil `explain.ts` jede
SyntaxError selbst beantwortet (mit „Syntaxfehler“ als Rückfall), kam die passende Regel in
[hints.ts](../../src/runtime/hints.ts) nie zum Zug. Im Unit-Test nachgestellt: Titel „Syntaxfehler“ statt
„„=“ statt „==“?“. Das Muster nimmt jetzt beide Formen; Unit-Test und Browserprüfung in `test/help.py`.

### 2. Zwei Erklär-Schichten mit zwei Parsern (Backlog 4.12., Nr. 1)

`explain.ts` und `hints.ts` lasen die letzte Fehlerzeile mit zwei verschiedenen Parsern, und rund ein Drittel der
Regeln in `hints.ts` war toter Code: Für SyntaxError, IndentationError, TabError, IndexError, KeyError,
ZeroDivisionError und RecursionError antwortet `explain.ts` immer zuerst. Befund 1 ist genau so entstanden.

Umgesetzt: ein Parser (`parseFinalError`, jetzt in [traceback.ts](../../src/runtime/traceback.ts), von
`explain.ts` weiter exportiert), die toten Regeln sind gestrichen, der Kopf von `hints.ts` sagt, welche Schicht
wofür zuständig ist. Die einzige nützliche tote Regel („cannot assign to …“) ist als `explain.syntax.assign` in die
Kataloge gewandert. Ein neuer Test in [explain.test.ts](../../src/runtime/explain.test.ts) prüft 33 häufige
Meldungen gegen **beide Schichten zusammen** in beiden Sprachen (Titel und Tipp vorhanden, Titel nicht roh).

Bewusst nicht gemacht: die Regeln für Namen, Attribute, Importe und gängige TypeError/ValueError bleiben in
`hints.ts` als Rückfall für Varianten, die `explain.ts` nicht trifft (`<lambda>()`, gepunktete Modulnamen). Eine
einzige Tabelle mit Texten in den Katalogen wäre der nächste Schritt, ist aber eine Übersetzungsarbeit von rund
30 Schlüsseln je Sprache und kein Fehler.

### 3. „Korrigieren“ tat nichts, wenn der Name nicht auf der markierten Zeile stand (Backlog 4.12., Nr. 2)

[editorHost.ts](../../src/ui/editorHost.ts): Das Widget kennt jetzt seine Zeile und zeigt den Knopf nur, wenn der
falsche Name dort wirklich steht. Vorher suchte erst der Klick und brach still ab.

### 4. Sprung auf Spalte 0 statt an die markierte Stelle (Backlog 4.12., Nr. 3)

`errorLocation` liest jetzt die Markierungszeile (`^^^`, `~~^~~`) unter dem Code des innersten Projekt-Frames und
liefert `offset` (gezählt ab dem Ende der Einrückung, so wie Python den Code zeigt).
[useProgram.ts](../../src/ui/useProgram.ts) rechnet die Einrückung der echten Zeile dazu und setzt den Cursor
dorthin — ohne Auswahl, damit der nächste Tastendruck nichts überschreibt. Unit-Tests für SyntaxError,
Laufzeitfehler mit `~^^^` und Frames ohne Markierung; im Browser geprüft (`test/help.py`).

## P3 — behoben

- **Embed: `notstarted` ohne Grund.** [docs/embed.md](../../docs/embed.md) sagt zu, dass `error` bei `notstarted`
  den Grund nennt. Lief schon ein Start oder wurde die Wahl der Startdatei abgebrochen, kam `run-finished` ohne
  `error`. [run.ts](../../src/embed/run.ts) setzt dann einen festen englischen Grund (wie die übrigen
  Protokollmeldungen); Test in [run.test.ts](../../src/embed/run.test.ts).
- **Ungeschützter `sessionStorage`-Zugriff** in [BackendPanel.tsx](../../src/backend/BackendPanel.tsx): Bei
  gesperrtem Speicher (Firefox „alle Cookies blockieren“, manche Sandbox-Frames) wirft der Zugriff, und zwar in
  einem Effect. Alle anderen 16 Storage-Zugriffe im Code sind abgesichert; dieser jetzt auch.
- **Doppelte Helfer** (offener Punkt aus PLAN): `safeStorage` stand zweimal wörtlich im Code, jetzt einmal in
  [config/storage.ts](../../src/config/storage.ts); `sameFiles` ebenso, jetzt in
  [project/sameFiles.ts](../../src/project/sameFiles.ts) (prüft zusätzlich, dass der Schlüssel im zweiten Objekt
  wirklich existiert — vorher galten `{a: undefined}` und `{b: undefined}` als gleich, praktisch ohne Folgen).
  Die beiden `hashText` bleiben getrennt: Der in `tasks/checks.ts` ist ein anderer Algorithmus, dessen Werte in
  Aufgaben gespeichert sind; ein Zusammenlegen würde gespeicherte Prüfungen ungültig machen.

## Doku — behoben

- **16 tote Links in `PLAN.md`**: Die Abschnitte vom 3. und 4.12. verlinkten mit `../src/…` und `embed.md`, als
  läge die Datei in `docs/`. Korrigiert; ein Linkprüfer über `PLAN.md`, `README.md`, `docs/` und `audit/` findet
  jetzt nichts mehr.
- **`docs/lti.md`**: Links mit `../../src/…:Zeile` (aus dem Repository heraus und mit Zeilennummer im Pfad) und
  auf das Backend-Repository als relativer Pfad. Jetzt richtige Pfade bzw. Code-Spans; der Satz „`docs/embed.md`
  nennt nur `load`, `get-files`, `submit`“ sagt jetzt, dass das der damalige Stand war.
- **`PLAN.md` widersprach dem Code**: „ein gestoppter Lauf zählt nicht mehr als ‚hat funktioniert‘“ — seit
  `563ba50` zählt er wieder (sonst fehlt „letzter Stand“ nach einem Stop). Satz korrigiert.

## Erneut geprüft, weiter offen

- **Konsole ohne Zusammenfassen gleicher Zeilen** (P3, Backlog 4.12.): Ein Fehler in einem Event-Handler kann die
  Konsole füllen. Nicht umgesetzt: Zusammenfassen ändert Zeilen nachträglich, und die Einbettungsseite verfolgt
  die Konsole über Zeilen-Ids ([run.ts](../../src/embed/run.ts)). Braucht eine kleine Protokollentscheidung
  (eigene Nachricht „Zeile wiederholt sich“ oder Zähler am Eintrag).
- **Fehler ohne `/project/`-Frame** zeigen nur den Konsolen-Hinweis, keine Karte (P3, Backlog 4.12.). Unverändert;
  ohne Projektzeile gibt es keinen Ort für die Karte.
- **Nur-Lese-Verbindungen im Relay** können Cursor und Konsolenzeilen einspielen (P3 aus dem 3.12., braucht eine
  Änderung des Wire-Formats).
- **Wacklige Browsertests** (`share.py` Pad-Tap, `a11y.py` Signatur-Tooltip): seit `62600fa`/`8b9ba85` mit
  längeren Wartezeiten und isolierten Läufen; in diesem Audit lief `a11y` durch (siehe Verifikation).
- Projektweit unverändert: Moodle-Abnahme LTI Schritt E, echte Geräte (Safari/iPad, Chromebook), Embed ohne
  `input()` von außen und ohne Weltbild, 301 von miniworlds.opencoding.de, Debugger.
