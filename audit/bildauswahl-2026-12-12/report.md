# Audit der Bildauswahl und des Kostümdialogs

Am 12. Dezember 2026 geprüft. Grundlage waren die sieben geänderten Dateien im Arbeitsverzeichnis gegenüber `b4678aa`. Die Befunde sind in Chromium gegen den lokalen Build nachgestellt.

## P2 — Eine fehlgeschlagene Speicherung verwirft die Bildbearbeitung

Beim Bearbeiten eines Projektbilds schließt **Verwenden** den Pixel-Editor, bevor der Schreibvorgang abgeschlossen ist. Ein simulierter Speicherplatzfehler zeigte „Das Bild konnte nicht gespeichert werden. Versuche es erneut.“ Nach erneutem Öffnen zeigte der Editor den ursprünglichen Stand. Vor dem Umbau blieb der Pixel-Editor bei einem Schreibfehler offen.

Den Editor mit seiner Zeichnung geöffnet lassen, bis das Speichern gelingt. Bei einem Fehler die Meldung direkt im Pixel-Editor anzeigen, damit sich derselbe Stand erneut speichern lässt. [ImageDialog.tsx:224](../../src/ui/ImageDialog.tsx#L224)

## P2 — Eine unlesbare Projektdatei bleibt auswählbar

Scheitert das Lesen eines Projektbilds, erscheint eine Karte mit Fragezeichen. Der Stift ist deaktiviert, die Karte selbst bleibt anwählbar. Bei einem simulierten Lesefehler für `unlesbar.png` schloss ein Klick den Hintergrunddialog und schrieb `self.add_background("images/unlesbar.png")` in den Python-Code.

Die Auswahl einer unlesbaren Datei unterbinden und den Fehler an ihrer Karte anzeigen. [ImageDialog.tsx:63](../../src/ui/ImageDialog.tsx#L63) · [ImageDialog.tsx:195](../../src/ui/ImageDialog.tsx#L195) · [ClassPanel.tsx:90](../../src/ui/project/ClassPanel.tsx#L90)

## P3 — Bei wenig Höhe verdrängt ein langer Dateiname die Bildauswahl

Bei 320 × 256 CSS-Pixeln und einem aktuellen Hintergrund mit einem 160 Zeichen langen Dateinamen maß der Dialoginhalt 230 px Höhe, allein der Kopfbereich jedoch rund 251 px. Für den scrollbaren Auswahlbereich blieben 24 px, die vollständig auf seinen Innenabstand entfielen. Die Fußzeile lag beim Öffnen unterhalb des sichtbaren Ausschnitts.

Für kurze Fenster den ganzen Dialog scrollbar machen oder dem Auswahlbereich eine Mindesthöhe geben. Den aktuellen Dateinamen bei Bedarf kürzen und den vollständigen Namen zugänglich halten. [style.css:395](../../src/style.css#L395) · [style.css:412](../../src/style.css#L412)

## P3 — Nach der ersten Kostümauswahl geht der Tastaturfokus verloren

Beim Öffnen der Bildauswahl per Tastatur und anschließendem Abbruch setzte Escape den Fokus auf **Bild hinzufügen** zurück. Nach Bestätigung des ersten Bildes per Enter lag der Fokus dagegen auf `body`. Der Knopf aus dem leeren Zustand wird durch einen neuen Knopf an einer anderen Stelle ersetzt. Der Dialog kann den Fokus daher nicht auf das ursprüngliche Element zurückgeben.

Nach der ersten Auswahl gezielt eine Aktion im Kostümdialog fokussieren, etwa **Bild übernehmen**. [CostumeDialog.tsx:83](../../src/ui/CostumeDialog.tsx#L83) · [CostumeDialog.tsx:156](../../src/ui/CostumeDialog.tsx#L156) · [useModalDialog.ts:14](../../src/ui/useModalDialog.ts#L14)

## Bereits vorhanden — Die Kostümvorschau zeigt weiter den alten Bildstand

Nach einer erfolgreichen Bearbeitung unter demselben Pfad nutzte die Vorschau weiterhin dieselbe Objekt-URL wie davor. Der Cache ist nach Pfad aufgebaut und verwendet die alte URL erneut. Die Vorschau sollte den Eintrag nach erfolgreichem Speichern erneut laden. [CostumeDialog.tsx:35](../../src/ui/CostumeDialog.tsx#L35)

## Verifikation

TypeScript-Prüfung und `git diff --check` liefen erfolgreich. Die Browserprüfungen deckten die Befunde sowie den Kategorienwechsel per Pfeiltaste und die Fokusrückgabe beim Abbruch ab.

## Umsetzung

Alle vier Regressionen und die veraltete Kostümvorschau wurden behoben. Die Browser-Regressionstests simulieren die Dateisystemfehler und prüfen Zeichnung, Rückgängig-Verlauf und erneutes Speichern. Außerdem prüfen sie die Vorschau, die Fokusrückgabe und die Bildauswahl bei 320 × 256 CSS-Pixeln. [Browser-Regressionstests](../../test/images.py)
