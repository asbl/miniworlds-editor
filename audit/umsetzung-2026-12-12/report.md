# Audit der Umsetzung: Klassen/Objekte-Seitenleiste, Dateibaum, Bausteine

Stand: 12. Dezember 2026, Arbeitsbaum gegen `b5ccfe8` (37 Dateien geändert, +853/−238, plus 6 neue Dateien). Geprüft wurden alle Änderungen der beiden Audits [`dateien-seitenleiste-2026-12-12`](../dateien-seitenleiste-2026-12-12/report.md) und [`klassen-objekte-2026-12-12`](../klassen-objekte-2026-12-12/report.md): Diff zeilenweise gelesen, Typsicherheit und Unit-Tests lokal ausgeführt, Bauprozess laufen lassen. Die Playwright-Suiten wurden nur textlich an die neuen Beschriftungen angepasst, hier aber **nicht** ausgeführt (kein Browser/Pyodide in dieser Umgebung) — die CI führt sie aus (`.github/workflows/ci.yml` ist um `test/files.py` ergänzt).

**Gesamteindruck:** Die Umsetzung ist sauber und klein gehalten. Keine toten Schlüssel, keine Debugging-Reste, i18n-Parität (de/en) wird durch den bestehenden Paritätstest erzwungen und greift. Zwei P3-Hinweise unten, kein P2.

## Geprüft und ohne Befund

### Klassen- und Objekte-Reiter (`ClassPanel`, `ObjectPanel`, `UmlDiagram`, `objects.ts`)

- **Verknüpfung in beide Richtungen:** Objekttyp ist nur verlinkt, wenn `classObjectLinks` eine eindeutige Zuordnung findet (Name eindeutig, `assignTo` gesetzt, `kind` passt) — [objects.ts:535](../../src/uml/objects.ts#L535). Umgekehrt zeigt die Klasse „Im Code: name“ / „Im Code: n Objekte“ und filtert die Objektliste. Mehrdeutige Namen (Duplikate, Bibliotheksnamen) werden nicht verlinkt, wie gefordert.
- **Code vs. Welt:** Bei aktivem Experiment steht über beiden Reitern der `WorldStrip` mit „In der Welt · n Figuren“ und dem Pick-Hinweis; mit Auswahl erscheint die vorhandene `ActorCard` am selben Ort ([Sidebar.tsx:118](../../src/ui/project/Sidebar.tsx#L118), [ProjectView.tsx](../../src/ui/ProjectView.tsx)). Der Krabben-Aufgabentext verzichtet jetzt auf „unten erscheinen ihre Eigenschaften“.
- **Liste | Diagramm:** Die Umschaltung liegt in `ClassPanel`, die Liste zeigt eigene Klassen zuerst (Welt, Akteur, Sonstige, dann Name), Bibliotheken hinten; Mitglieder sind pro Zeile aufklappbar, „… +n“ ist im Diagramm ein klickbarer „n weitere anzeigen“-Button ([UmlDiagram.tsx](../../src/uml/UmlDiagram.tsx)). Bibliotheksklassen sind im Kopf keine Sprung-Schaltfläche mehr, sondern Text — das Kontextmenü (⋯) bleibt ohne Ansichtswechsel erreichbar.
- **Codesprünge:** Klassen, Methoden, Attribute und Objekte rufen einheitlich `openSource` auf, das den Editor-Pane sichtbar macht ([ProjectView.tsx](../../src/ui/ProjectView.tsx)); der Fokus landet nach dem Reiterwechsel über `linkedTarget` auf der richtigen Zeile.
- **Ladezustände:** Die Objektliste unterscheidet „waiting/unsupported/error“ statt „Noch keine Objekte“; der Leer-Hinweis des Diagramms empfiehlt „Neue Klasse …“ nur, wenn Anlegen im Projekttyp erlaubt ist (`uml.emptyNoCreate`).
- **Ereignis-Texte:** `eventLabel` bildet Handler-Namen auf die Bedeutung ab (exakte Namen vor Präfixen, Decorator `register_sensor`/`register_message` gewinnen); unbekannte Namen zeigen den Python-Namen ([eventLabel.ts](../../src/events/eventLabel.ts)). Der Dialog nennt vor der Auswahl das Ziel: „Für alle Figuren der Klasse …“ / „Nur für …“ / „Für die Klasse …“ ([reactDialog.ts](../../src/events/reactDialog.ts)). Einheitlich „Ereignis hinzufügen …“ und „Kostüme bearbeiten …“, die verwaisaten Schlüssel `objects.react` und `uml.menu.react` sind entfernt.

### Dateibaum (`FileTree`, `useCollapsedFolders`, `useFileOps`, `ContextMenu`)

- Klappzustand liegt projektbezogen außerhalb der Komponente und überlebt Reiterwechsel und Reload (localStorage-Schlüssel `miniworlds-editor.tree`, pro Projekt). Rechtsklick, Shift+F10 und Menütaste öffnen dasselbe Menü wie ⋯. Der Baum hat `tree`/`treeitem`-Rollen, Roving-Tabindex, Pfeil-/Pos1-/Ende-Navigation; die aktive Datei wird in den sichtbaren Bereich gescrollt. Filter, „Alle einklappen/ausklappen“, „Neue Datei hier …“ (mit `prefill`) und „Neue Klasse hier …“ in `classes/`, Drop auf einen Ordner landet in diesem Ordner und wird hervorgehoben.
- `newFile(prefill)` war im Kern bereits vorhanden; die Änderung reicht den Parameter nur noch durch — korrekt verdrahtet über `Sidebar` → `ProjectView` → `FileTree`.

### Bausteine-Übersicht (`BlocksPanel`, `insert.ts`, `editorHost.ts`)

- Neuer Seitenleisten-Reiter „Bausteine“: durchsuchbar (Etikett, Erklärung, Code, Gruppe), zeigt pro Baustein die Codezeile und was an der Cursorstelle fehlt (`blockStates` liest den Live-Editorzustand über `EditorHost.blockStates`). „Einfügen“ wechselt zum Editor; bei nur einem möglichen Objekt entfällt die Rückfrage im Editor selbst. `preview` wurde von `BlocksMenu` nach `insert` verschoben und wird von beiden genutzt — keine Doppelung.

### Tests und Doku

- Neue Unit-Tests: `FileTree.test.ts` (5), `eventLabel.test.ts` (5), `blockStates` in `insert.test.ts` (4). Browser-Regressionen: `test/files.py` (neu, in CI und README aufgenommen), Erweiterungen in `test/blocks.py` und `test/a11y.py` (axe auch für den Bausteine-Reiter und die Detailansicht), Textanpassungen in `engine.py`, `student.py`, `templates.py`, `images.py`, `layout.py` („Attribute und Methoden“ statt „Details“). `PLAN.md` und `README.md` sind aktualisiert.

## Verifikation (lokal)

- `tsc --noEmit`: fehlerfrei.
- `vitest run`: 93 Dateien, 897 Tests bestanden (inkl. i18n-Parität de/en, damit alle neuen Schlüssel in beiden Sprachen existieren).
- `vite build`: erfolgreich.

## P3 — Hinweise (alle behoben, siehe „Behebung“ unten)

1. **Browser-Suiten lokal nicht ausführbar** — inzwischen lokal gelaufen, siehe „Behebung“.
2. **Start-Reiter-Präferenz deckt „Bausteine“ nicht ab** — behoben: `preferences.ts` und der Einstellungsdialog erlauben jetzt `'blocks'` als Start-Reiter (`prefs.sidebar.blocks` in de/en).
3. **Listenmodus des Diagramms ohne axe-Check** — behoben: `test/a11y.py` prüft jetzt wide und narrow die Listenansicht und eine aufgeklappte Klasse auf axe-Verstöße.

## Behebung (12. Dezember 2026, später am selben Tag)

- **Start-Reiter „Bausteine“:** `Preferences['sidebar']` um `'blocks'` erweitert, Parsing in `parsePreferences` angepasst, Option im Einstellungsdialog ergänzt ([preferences.ts](../../src/ui/preferences.ts), [App.tsx](../../src/ui/App.tsx), de/en `prefs.sidebar.blocks`). Nicht-Projektarten öffnen weiterhin „Dateien“ ([ProjectView.tsx:148](../../src/ui/ProjectView.tsx#L148)).
- **axe für die Listenansicht:** `test/a11y.py` wechselt im Klassen-Reiter auf „Liste“, prüft axe, klappt eine Klasse auf und prüft erneut — in beiden Breiten (wide/narrow).
- **Browser-Tests lokal ausgeführt** (Chromium, gegen `vite preview` des aktuellen Builds): `files.py`, `a11y.py`, `blocks.py`, `engine.py`, `layout.py`, `templates.py`, `student.py`, `images.py`, `miniworlds.py`, `rename.py`, `responsive.py`, `smoke.py`, `experiment.py` — alle bestanden. Dabei fiel auf: Der Klassenklick schaltet auf schmalen Screens jetzt konsequent zum Editor-Pane (Audit-Punkt 3); `test/images.py` musste deshalb nach dem Klassenklick die Seitenleiste über die Pane-Tabs wieder einblenden (`class_action` klickt „Dateien“, wenn `.pane-tabs` existiert). Zwei erste Läufe von `layout.py`/`templates.py`/`student.py` scheiterten an einem flaky Pyodide-Boot (`.cm-content` Timeout), beim Wiederholen bestanden sie vollständig.
- **Nach den Korrekturen erneut:** `tsc --noEmit` fehlerfrei, `vitest run` 93 Dateien / 897 Tests bestanden, `vite build` erfolgreich.

## Offene Punkte

- Praxistest mit Lernenden aus den Audits (drei Aufgaben: Krabbe setzen/Würmer zählen, Ereignis nur für `schiff` vs. alle Raumschiffe, Codesprung bei 800 px) steht noch aus — die Umsetzung adressiert alle drei, gemessen wurde nicht.
- `audit/*/` liegen unversioniert im Baum; beim Commit mit aufnehmen oder ignorieren, je nach Prozess.
