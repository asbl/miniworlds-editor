# Nachprüfung: Navigation der linken Seitenleiste

12. Dezember 2026 · Arbeitsbaum gegen `b5ccfe8` · Ergänzung zum [Umsetzungsaudit](report.md)

**Stand nach der Korrektur:** Die vier Befunde und der Suchkurzbefehl in der schmalen Ansicht sind behoben. Die folgenden Abschnitte dokumentieren den ursprünglichen Fehlerzustand.

- Während ein Werkzeug aktiv ist, bleibt „Dateien“ per Tastatur erreichbar. Die Pfeiltasten gehen vom fokussierten Reiter aus. `Strg+Umschalt+F` öffnet die sichtbare Projektsuche statt zusätzlich die CodeMirror-Suche.
- Erkannte Klassen machen den Reiter auch ohne Manifest verfügbar. Die Startwahl „Bausteine“ wartet auf die erste Datei. Das Anlegen von Klassendateien bleibt auf Projekte mit Manifest beschränkt.
- [Dateien-Browsertest](../../test/files.py) prüft den Rückweg aus allen vier Werkzeugen, die schmale Suche, die Startwahl und den Typ-Link. [Reitertests](../../src/ui/project/sidebarTabs.test.ts) prüfen auch Klassen ohne Instanzen. [Ereignistests](../../src/events/eventLabel.test.ts) setzen beide Sprachen explizit und stellen die ursprüngliche Sprache wieder her.
- Produktionsbuild und alle 904 Unit-Tests bestanden auch mit dem Standard-Timeout. In Chromium bestanden `smoke.py` und `files.py`. `blocks.py` bestand beim zweiten Lauf; der erste scheiterte beim Breitentest direkt nach dem Wechsel auf 390 Pixel.

## P2 – Aus den Werkzeugen fehlt der Tastaturrückweg

**Reproduktion in Chromium:** „Dateien“ fokussieren, zweimal `Tab`, `Enter`, mit den Pfeiltasten ein Werkzeug wählen und bestätigen. Vom Menüknopf „Werkzeuge“ führt `Umschalt+Tab` direkt zum Startknopf der Hauptleiste. Das gilt für Bausteine, Referenz, Suchen und Verlauf. Der anfängliche Fokus auf „Baustein suchen“ funktioniert; der Fehler liegt im Rückweg.

**Ursache:** [Sidebar.tsx:115](../../src/ui/project/Sidebar.tsx#L115) gibt nur dem aktiven Hauptreiter `tabIndex=0`. Bei einem Werkzeug bleibt für jeden Hauptreiter `-1`. Die Pfeiltasten greifen nur innerhalb der übersprungenen Reiterliste. Bei Referenz und Suche war der aktive Reiter zuvor selbst fokussierbar.

**Abhilfe und Test:** Einen sichtbaren Hauptreiter als Tastatureinstieg behalten, etwa den zuletzt verwendeten, ersatzweise „Dateien“. Die Pfeiltasten vom fokussierten Reiter aus berechnen. Für alle vier Werkzeuge ohne Mausklick zurücknavigieren und mit `Enter` oder `Leertaste` die Dateien öffnen. Eine reine axe-Prüfung erkennt diesen Ablauf nicht.

## P2 – Vorhandene Klassen werden ausgeblendet, bleiben aber verlinkt

**Reproduktion in Chromium:** „Neues Projekt → Einzelne Datei“ anlegen. In `main.py` eine Klasse `Figur(mw.Actor)` definieren und ein Objekt `figur = Figur((50, 50))` erzeugen. Nach dem Laden des Klassenmodells gibt es nur „Dateien“ und „Objekte“. Unter „Objekte“ öffnet der Typ-Link „Figur“ trotzdem das Diagramm. Kein Reiter ist ausgewählt und `#sidebar-panel` hat weder `aria-label` noch `aria-labelledby`. Ohne eine verlinkte Instanz fehlt auch dieser Zugang zum Diagramm.

**Ursache:** [sidebarTabs.ts:20](../../src/ui/project/sidebarTabs.ts#L20) schließt Klassen allein anhand des Projekttyps aus. Das [Modell](../../src/uml/useModel.ts#L13) liest dagegen auch Klassen aus `main.py`. Der [Typ-Link](../../src/ui/ProjectView.tsx#L529) setzt den ausgeblendeten Reiter direkt. Die [Rückfalllogik](../../src/ui/ProjectView.tsx#L226) reagiert nur auf nachträglich verschwundene Inhalte.

**Abhilfe und Test:** „Klassen“ auch bei tatsächlich erkannten eigenen Klassen anbieten. Die Berechtigung zum Erstellen neuer Klassendateien davon getrennt lassen. Einzeldateien mit und ohne Instanz prüfen; nach einem Typ-Link müssen der ausgewählte Reiter und die Panel-Beschriftung übereinstimmen.

## P2 – Neuer Test schlägt unter englischer Node-Sprache fehl

[eventLabel.test.ts:37](../../src/events/eventLabel.test.ts#L37) erwartet „In jedem Schritt“, setzt die Sprache aber nicht. Unter Node 24 mit `navigator.language === 'en-US'` liefert die [Spracherkennung](../../src/i18n/index.ts#L31) korrekt „On every step“. Der Fehler trat in beiden vollständigen Testläufen auf. Das ist ein Testfehler, kein Übersetzungsfehler.

**Abhilfe und Test:** Im Test die Sprache explizit mit `setLang('de', false)` wählen und anschließend die vorherige Sprache wiederherstellen. Die Prüfung unter deutscher und englischer Umgebung ausführen.

## P3 – Startwahl „Bausteine“ wird bei Einzeldateien ignoriert

**Reproduktion in Chromium:** „Seitenleiste beim Öffnen → Bausteine“ einstellen, dann ein Einzeldatei-Projekt anlegen. Trotz geöffneter `main.py` startet „Dateien“. „Werkzeuge → Bausteine“ ist verfügbar. [ProjectView.tsx:149](../../src/ui/ProjectView.tsx#L149) überschreibt die Startwahl bei jedem Projekt ohne Manifest. Nur dann ausweichen, wenn die gewählte Ansicht nach dem Öffnen der Startdatei nicht verfügbar ist.

## Abgrenzung: bestehendes Problem der schmalen Ansicht

Bei 390 Pixel Breite und Fokus im Editor aktiviert `Strg+Umschalt+F` das Suchpanel im Hintergrund. Die sichtbare Ansicht bleibt `editor`, der Fokus landet in der CodeMirror-Suche. [openSearch](../../src/ui/ProjectView.tsx#L357) wechselt anders als `openHistory` nicht zu `files`. Dieser Pfad bestand schon vor dem Umbau. Die Bedienung über „Werkzeuge → Suchen“ aus der sichtbaren Seitenleiste ist davon nicht betroffen.

## Prüfergebnisse vor der Korrektur

- `npm run typecheck` und `git diff --check` bestanden.
- Zwei vollständige Vitest-Läufe: 901 bzw. 900 von 903 Tests bestanden. Neben dem auch isoliert reproduzierbaren Sprachfehler liefen ein bzw. zwei Collab-Tests ins Zeitlimit. Beim separaten Lauf mit Standard-Timeout bestanden alle 34 Collab- und 6 Seitenleisten-Tests. Unter `de-DE` mit verlängertem Timeout bestanden diese zusammen mit den 5 Ereignis-Tests (45/45).
- Chromium gegen den vorhandenen lokalen Build: Die Seitenleistenprüfungen in `test/a11y.py` bestanden bei 1366 und 390 Pixel Breite. Die Suite insgesamt scheiterte nur an `dark: signature tooltip shows`. Ein Zusammenhang mit der Seitenleistenänderung ist nicht belegt.
- Die zusätzlichen Tastatur- und Einzeldatei-Szenarien wurden separat in Chromium reproduziert. Sie sind nicht Bestandteil der automatisierten Tests im Repository.
