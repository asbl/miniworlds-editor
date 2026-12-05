# Audit: Fehlermeldungen für Schüler (P1 aus der Analyse vom 4.12.2026)

Datum: 4.12.2026. Geprüft und umgesetzt wurde der P1-Punkt aus der Analyse „Wie kann für Schüler der Umgang
mit Fehlermeldungen noch optimiert werden“: (a) die Fehlerkarte im Editor zeigte oben den rohen englischen
`NameError: …`, (b) 19 von 52 häufigen Fehlermeldungen bekamen gar keine Klartext-Erklärung.

Umfang des Changes (6 Dateien):

- [src/runtime/hints.ts](../../src/runtime/hints.ts) — jede Regel hat jetzt einen Pflicht-Titel (`Rule.title`,
  Helfer `R(...)`); zehn neue Regeln schließen die Lücken (`len()` auf falschem Typ, `„in“` mit falschem linken
  Operanden, `must be X, not Y`, unäre Operatoren, `max()/min()` auf leerer Folge, `math domain error`,
  `OverflowError`, `AssertionError`, relative Importe, `UnicodeDecodeError`); neues `explainFull()` liefert
  Titel + Tipp.
- [src/runtime/explain.ts](../../src/runtime/explain.ts) — `explainKnown` liefert `{ title, tip }` (jede
  `explain.*`-Nachricht hat per Namenskonvention einen `errortitle.*`-Titel); `errorNote()` zeigt den
  übersetzten Titel und fällt bei unbekannten Fehlern auf das rohe `Kind: message` zurück; `explainError()`
  bleibt Tip-only für die Konsolen-Hintzeile ([runner.ts](../../src/runtime/runner.ts)).
- [src/i18n/student.de.ts](../../src/i18n/student.de.ts), [src/i18n/student.en.ts](../../src/i18n/student.en.ts) —
  40 `errortitle.*`-Schlüssel je Sprache. Parität erzwingt der Typ von `studentEn` (`Record<keyof typeof
  studentDe, string>`) plus [i18n.test.ts](../../src/i18n/i18n.test.ts).
- Tests: [explain.test.ts](../../src/runtime/explain.test.ts), [hints.test.ts](../../src/runtime/hints.test.ts).

## Ergebnis

**Keine offenen P1/P2 im Change.** Alle automatisierten Prüfungen grün (siehe [verifikation.md](verifikation.md)):
818 Unit-Tests, `tsc --noEmit`, i18n-Parität. Der Gap-Scan über 22 häufige Fehlermeldungen ging von „ohne Tipp“
bei 19/52 (Stichprobe vor dem Change) auf 7/22 — die restlichen 7 sind gewollt stumm (SystemExit,
KeyboardInterrupt, MemoryError, OSError, StopIteration, eigene RuntimeError/Exception), weil dazu keine
zuverlässige Aussage möglich ist.

Beispiele für die Karte nach dem Change: `len() auf falschem Typ` / `„in“ mit falschem Typ` /
`Division durch null` / `Klammer nicht geschlossen` (en: `len() on wrong type`, `Unknown name`, …);
unbekannte Fehler behalten den Roh-Titel (`MyOwnError: something`).

## Bekannte Restpunkte (Backlog, nicht Teil dieses Changes)

1. **P2 — zwei Erklär-Schichten mit Überlappung**: [explain.ts](../../src/runtime/explain.ts) (i18n,
   miniworlds-spezifisch) und [hints.ts](../../src/runtime/hints.ts) (Regex-Tabelle, inline de/en) matchen
   dieselben Fehlertypen doppelt und haben zwei Parser (`parseFinalError` vs. `errorLine`). Zusammenführen in
   eine Tabelle wäre der nächste Schritt; Risiko gering, Pflegeaufwand sinkt.
2. **P2 — „Korrigieren“-Button sucht nur die markierte Zeile**: [editorHost.ts:100](../../src/ui/editorHost.ts);
   steht der Name nicht auf dieser Zeile, passiert beim Klick nichts. Auf Datei-Suche erweitern oder Button
   deaktivieren.
3. **P2 — Sprung auf Spalte 0**: [useProgram.ts:94](../../src/ui/useProgram.ts), obwohl SyntaxError-Tracebacks
   eine Caret-Position liefern.
4. **P3 — Konsole ohne Dedup**: [runner.ts:137](../../src/runtime/runner.ts) hängt jede Zeile an; derselbe
   Fehler in einem Event-Handler flutet die Konsole.
5. **P3 — Fehler ohne `/project/`-Frame** zeigen nur den Konsolen-Hinweis, keine Karte
   ([useProgram.ts:155](../../src/ui/useProgram.ts)).
6. **Browsertests lokal nicht gelaufen**: `test/help.py` (Fehlerkarte, Fix-Button, „letzter Stand“) braucht Netz
   für Pyodide; die CI führt sie aus. Unit-seitig sind Titel/Tipp/Fix abgedeckt.

## CI-Folgefixes auf diesem Branch (nach dem ersten PR-Lauf)

- `test/layout.py` prüfte bisher, dass die Karte das rohe `AttributeError` nennt — angepasst auf den
  deutschsprachigen Titel („Attribut existiert nicht“) plus Tippfehler-Name im Tipp.
- `src/ui/useProgram.ts`: ein vom Nutzer gestoppter Lauf ohne Fehler markiert wieder den Stand als
  „der lief“ (`onWorked`), damit die Wiederherstellen-Schaltfläche erscheint — `test/help.py` erwartet
  das. Das `RunOutcome` für die Einbettungsseite bleibt `stopped`.
- Flaky ohne Befund: `test/share.py` (Pad-Tap, 8-s-Timeout) und `test/a11y.py` (dunkler Signatur-Tooltip)
  schlugen in einzelnen Läufen fehl, in anderen nicht; Inhaltlich nichts mit diesem Change zu tun.

## Hygiene-Hinweis

Im Arbeitsbaum lagen während des Audits uncommittete Änderungen, die **nicht** zu diesem Change gehören
(Pausiert-Hinweis im Experimentiermodus: `src/ui/WorldPanel.tsx`, `src/ui/experimentHint.ts`,
`src/style.css`, `src/i18n/de.ts`, `src/i18n/en.ts`, `src/i18n/index.ts`, `test/experiment.py`). Sie wurden
beim Commit dieses Changes bewusst ausgelassen und liegen weiterhin uncommittet vor.
