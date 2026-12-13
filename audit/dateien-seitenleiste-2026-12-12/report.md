# Bedienprüfung: Dateien-Seitenleiste

Stand: 12. Dezember 2026, `b5ccfe8`. Geprüft wurden der Dateibaum, seine Reiter und die Dateiaktionen. Die Befunde wurden im lokalen Chromium-Build gegen den mitgelieferten Startprojekt nachgestellt. Es gab keinen Nutzertest.

**Empfehlung:** Der Baum ist grundsätzlich verständlich (Ordner zuerst, alphabetisch, Start-Datei markiert). Zuerst sollten die zwei P2-Befunde behoben werden: Rechtsklick und der verlorene Klappzustand. Danach machen ordnerbezogene Aktionen und ein Dateinamen-Filter den Baum auch in größeren Projekten angenehm. **Alle Befunde sind inzwischen umgesetzt, siehe unten.**

## P2 — Rechtsklick auf eine Datei zeigt keine Aktionen

Ein Klick mit der rechten Maustaste auf `main.py` öffnet im Editor kein Menü; die Aktionen „Als Startdatei festlegen“, „Umbenennen“ und „Löschen“ sind nur über die `⋯`-Schaltfläche erreichbar. Im Klassendiagramm öffnet Rechtsklick dagegen ein Menü. Wer aus anderen Dateiwerkzeugen kommt, probiert am Dateibaum zuerst den Rechtsklick und landet beim Browser-Menü.

Dieselbe Menüliste wie bei `⋯` anzeigen, sobald auf eine Zeile `contextmenu` ausgelöst wird, und den Standardkontextmenü abbrechen. [FileTree.tsx:89](../../src/ui/FileTree.tsx#L89) · [ContextMenu.tsx:13](../../src/ui/ContextMenu.tsx#L13) · [UmlDiagram.tsx:64](../../src/uml/UmlDiagram.tsx#L64)

## P2 — Eingeklappte Ordner sind nach einem Reiterwechsel wieder offen

Der Klappzustand liegt im lokalen Zustand von `FileTree`. Der Reiterwechsel zu „Klassen“ und zurück zu „Dateien“ baut die Komponente neu: `classes/` war nach dem Zuklappen offen, die beiden Python-Dateien wieder sichtbar. Dasselbe passiert beim Verlassen und erneuten Öffnen des Projekts. In großen Projekten mit vielen Ordnern muss man nach jedem Wechsel erneut einklappen.

Den Zustand außerhalb der Komponente halten (in `ProjectView` neben dem Reiter oder im Browser gespeichert) und die `FileTree`-Instanz beim Reiterwechsel behalten. Zusätzlich einen Befehl „Alle einklappen“ anbieten; bei sehr vielen Dateien zunächst tief liegende Ordner geschlossen starten. [FileTree.tsx:57](../../src/ui/FileTree.tsx#L57) · [Sidebar.tsx:115](../../src/ui/project/Sidebar.tsx#L115) · [style.css:130](../../src/style.css#L130)

## P3 — Aktionen beziehen sich nicht auf den Ordner, in dem man steht

Das Menü eines Ordners enthält nur „Umbenennen“ und „Löschen“. „Neue Datei …“ öffnet das Dialogfeld mit einem leeren Namensfeld, obwohl `newFile` einen `prefill` annimmt; dieser Parameter wird nirgends übergeben. Eine Datei in `classes/` muss man daher als `classes/Name.py` von Hand eintippen. Ebenso landet eine Datei, die man auf einen Ordner zieht, immer im Projektstamm (Bilder unter `images/`), nicht in diesem Ordner — das Ablegen zeigen die Zeilen nicht an.

Dem Ordnermenü „Neue Datei hier …“ und „Neue Klasse hier …“ geben und den Pfad als `prefill` durchreichen. Beim Ziehen den Zielordner berücksichtigen und ihn während des Ziehens hervorheben. [FileTree.tsx:89](../../src/ui/FileTree.tsx#L89) · [useFileOps.ts:40](../../src/ui/project/useFileOps.ts#L40) · [useFileOps.ts:112](../../src/ui/project/useFileOps.ts#L112) · [ProjectView.tsx:448](../../src/ui/ProjectView.tsx#L448) · [ProjectView.tsx:387](../../src/ui/ProjectView.tsx#L387)

## P3 — Das Kontextmenü lässt sich nur mit der Pfeil-abwärts-Taste öffnen

Fokus auf der `⋯`-Schaltfläche: `Shift+F10` und die Menütaste öffnen das Menü nicht (geprüft: kein Menü im DOM), nur `ArrowDown` tut es. Die Schaltfläche meldet zwar `aria-haspopup="menu"`, die üblichen Tasten für Kontextmenüs fehlen.

In `contextMenuButton` auch `Shift+F10` und die Menütaste behandeln und das Menü an der Schaltfläche öffnen. [ContextMenu.tsx:13](../../src/ui/ContextMenu.tsx#L13)

## P3 — Der Baum ist kein Tastatur-Baum, die aktive Datei bleibt außer Sicht

Die Liste hat keine `tree`-Rolle, die Zeilen keine `treeitem`-Rolle; zwischen Zeilen gibt es keine Pfeiltasten-Navigation, sondern nur Tab über jede einzelne Schaltfläche (zwei pro Dateizeile). Wird eine Datei aus einem anderen Bereich geöffnet, scrollt der Baum nicht zu ihr; nach einem Reiterwechsel steht er mitten in einem langen Projekt wieder oben.

Rollen und `aria-level` ergänzen, eine Zeile mit roving tabindex fokussieren und Pfeiltasten sowie Enter zum Öffnen und Ein-/Ausklappen auswerten. Die aktive Zeile beim Öffnen in den sichtbaren Bereich scrollen. [FileTree.tsx:73](../../src/ui/FileTree.tsx#L73) · [Sidebar.tsx:115](../../src/ui/project/Sidebar.tsx#L115)

## P3 — Dateien lassen sich im Baum nicht nach Namen filtern

Die Registerkarte „Dateien“ hat kein Suchfeld (geprüft: kein Textfeld in der Seitenleiste). Die Suche durchsucht den Inhalt aller Dateien, nicht ihre Namen. Bei einem Projekt mit hunderten Dateien hilft das nicht, wenn nur der Name einer Datei bekannt ist.

Ein schmales Filterfeld über dem Baum, das nicht passende Dateien ausblendet und ihre übergeordneten Ordner stehen lässt, oder eine Option „Dateinamen“ in der Projektsuche. [Sidebar.tsx:115](../../src/ui/project/Sidebar.tsx#L115) · [SearchPanel.tsx:18](../../src/ui/SearchPanel.tsx#L18)

## Bereits vorhanden

Ordner kommen vor Dateien, beides alphabetisch; die Start-Datei trägt ein Badge und lässt sich über das Kontextmenü wechseln; ungespeicherte Dateien zeigen einen Punkt. Umbenennen und Löschen funktionieren auch für Ordner, mit Sicherheitsfrage und Verlaufseintrag. Dateien können in das Projekt gezogen werden. Die Reiter sind mit Pfeiltasten erreichbar, das „Hinzufügen“-Menü ebenfalls per Tastatur. Auf schmalen Bildschirmen gibt es einen eigenen Bereich „Dateien“.

## Verifikation

`npm test` lief mit 892 Tests erfolgreich (einschließlich der neuen Unit-Tests für `buildTree` und `filterTree`). Im headless Chromium gegen den lokalen Build wurden die Befunde nachgestellt: Zeilen vor und nach dem Zuklappen von `classes/`, Zustand nach Reiterwechsel und Neuladen, Rechtsklick auf `main.py`, Menüeinträge des Ordners, `Shift+F10` und Menütaste, der Anfangswert des Dialogs „Neue Datei …“, fehlende Textfelder und Rollen des Baums. Diese Ausgangslage ist oben beschrieben; die Korrekturen sind mit `test/files.py` und `test/smoke.py` geprüft.

## Umsetzung

- **Rechtsklick und Tastatur:** Ein `contextmenu` auf einer Zeile öffnet dasselbe Menü wie die `⋯`-Schaltfläche. `Shift+F10` und die Menütaste öffnen es auf der fokussierten Zeile bzw. Schaltfläche. [FileTree.tsx](../../src/ui/FileTree.tsx) · [ContextMenu.tsx](../../src/ui/ContextMenu.tsx)
- **Klappzustand:** `useCollapsedFolders` hält die geschlossenen Ordner je Projekt außerhalb von `FileTree` und speichert sie im Browser. Ein Reiterwechsel und ein Neuladen ändern die Ansicht nicht. Über dem Baum gibt es zusätzlich „Alle Ordner einklappen/ausklappen“. [useCollapsedFolders.ts](../../src/ui/project/useCollapsedFolders.ts) · [ProjectView.tsx](../../src/ui/ProjectView.tsx)
- **Ordnerbezogene Aktionen:** Das Ordnermenü bietet „Neue Datei hier …“ mit `classes/` als Anfangswert; im Ordner `classes` zusätzlich „Neue Klasse hier …“ (Klassendateien gehören dorthin, Importe und Klassendiagramm setzen das voraus). Ein Drop auf einen Ordner landet in diesem Ordner und markiert ihn während des Ziehens. [FileTree.tsx](../../src/ui/FileTree.tsx) · [useFileOps.ts](../../src/ui/project/useFileOps.ts)
- **Tastatur-Baum:** `role="tree"`/`treeitem`, `aria-level`, ein Fokus pro Zeile, Pfeiltasten (auch links/rechts zum Ein-/Ausklappen), Pos1/Ende; die aktive Datei wird in den sichtbaren Bereich gescrollt. Die `⋯`-Schaltfläche ist aus der Tab-Reihe genommen, ihre Aktionen bleiben per Tastatur erreichbar. [FileTree.tsx](../../src/ui/FileTree.tsx)
- **Filter:** Ein Suchfeld über dem Baum blendet Nicht-Treffer aus und behält die übergeordneten Ordner; eine Meldung erscheint bei null Treffern. [FileTree.tsx](../../src/ui/FileTree.tsx) · [style.css](../../src/style.css)
- **Tests:** Neue Browser-Regressionen in `test/files.py` (Klappzustand über Reiter und Reload, Rechtsklick, Tastatur, Ordneraktionen, Filter, Baumrollen, Drop auf Ordner, Alle-einklappen, axe), Unit-Tests in `FileTree.test.ts`. `test/files.py` ist in CI und README aufgenommen. Alle Prüfungen liefen erfolgreich; `test/smoke.py` blieb ohne Regression.
