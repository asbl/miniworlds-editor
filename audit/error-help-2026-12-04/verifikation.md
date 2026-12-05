# Verifikation zum Audit error-help-2026-12-04

Datum: 4.12.2026, Branch `feat/compat-check-with-lti`, Arbeitsbaum = Branch + dieser Change (die uncommitteten
 Fremdänderungen am Pausiert-Hinweis waren dabei, siehe report.md „Hygiene-Hinweis“).

## Automatisierte Prüfungen (alle selbst ausgeführt)

| Prüfung | Befehl | Ergebnis |
|---|---|---|
| Unit-Tests gesamt | `npx vitest run` | 89 Dateien, **818/818 bestanden** |
| Typprüfung | `npx tsc --noEmit` | fehlerfrei |
| i18n-Parität (Schlüssel de==en, keine leeren Texte, Platzhalter gleich) | Teil der Unit-Tests: `src/i18n/i18n.test.ts` | bestanden |
| Regel-Abdeckung | `src/runtime/hints.test.ts` (11 Tests, inkl. der 10 neuen Regeln + `explainFull`) | bestanden |
| Karten-Titel Ende-zu-Ende | `src/runtime/explain.test.ts` (17 Tests: de/en-Titel, Regel-Tabellen-Fall, Raw-Fallback, `typoFix`) | bestanden |

## Gap-Scan (vorher/nachher)

Temporärer Vitest-Lauf (inzwischen wieder gelöscht) über Tracebacks mit 52 bzw. 22 häufigen Fehlermeldungen,
gemessen an `explainError(tb, 'de')`:

- vorher: 19/52 ohne Tipp (u. a. `len()` auf Zahl, `„in“` mit Zahl, `must be str`, unäres `-`, `max()/min()`
  leer, `math domain`, `OverflowError`, `AssertionError`, relativer Import, `UnicodeDecodeError`)
- nachher: 7/22 ohne Tipp — nur noch SystemExit, KeyboardInterrupt, StopIteration, MemoryError, OSError und
  eigene RuntimeError/Exception (gewollt: dazu gibt es keine zuverlässige Aussage)

Beispiel-Titel nach dem Change (de): `len() auf falschem Typ`, `„in“ mit falschem Typ`, `Falscher Typ`,
`Operator auf falschem Typ`, `Leere Folge`, `Ungültiger math-Wert`, `Zahl zu groß`, `assert nicht erfüllt`,
`Relativer Import`, `Datei nicht als Text lesbar`; en: `Unknown name`, `len() on wrong type`, …
Fallback bei unbekanntem Fehler: Roh-Titel `MyOwnError: something`.

## Nicht lokal geprüft

- Browsertests (`test/help.py` u. a.) — brauchen Netz für Pyodide/PyPI; laufen in der CI des PR.
- Manuelle Sichtprüfung der Karte im Editor (Breite, Sticky-Verhalten) — unverändert gegenüber dem
  bestehenden Widget, nur der Titel-Text ist neu.
