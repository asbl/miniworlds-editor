# Bedienprüfung: Klassen und Objekte

Stand: 12. Dezember 2026, `b5ccfe8`. Geprüft wurden die Komponenten, ihre deutschen Texte, die Navigation und die Modelle für zwei mitgelieferte Vorlagen. Die Zahlen unten stammen aus dem Objektparser und der Layoutfunktion, nicht aus Bildschirmaufnahmen. Es gab keinen Nutzertest.

**Empfehlung:** Die beiden Reiter behalten. Sie beantworten unterschiedliche Fragen: „Wie verhalten sich alle Krabben?“ und „Was macht diese eine Krabbe?“ Im Experiment kommt eine dritte Frage hinzu: „Welche Figuren sind gerade in der Welt?“ Dafür braucht es keinen dritten Reiter, aber eine sichtbare Unterscheidung zwischen Code und laufender Welt.

## Zuerst ändern

### 1. Platzierte Figuren dort auffindbar machen, wo man sie erwartet

Die erste Aufgabe in „Krabbe frisst Würmer“ lässt Lernende eine Krabbe und einen Wurm platzieren. Der Objektparser findet in der Vorlage nur `welt = Spielfeld(400, 300)`. Platzieren erzeugt keine benannte Variable im Python-Code. Der Zähler an der Klasse zeigt trotzdem eine Figur. Wer nun unter **Objekte** nach der Krabbe sucht, findet nur `welt`. Das ist fachlich korrekt, aber die Oberfläche erklärt den Unterschied nicht. Außerdem wandern die Eigenschaften der ausgewählten Figur beim Wechsel von **Klassen** zu **Objekte** von der Seitenleiste unter die Welt.

- Die bestehende Liste mit **Im Code** überschreiben. Bei aktivem Experiment darüber **In der Welt · 2 Figuren** anzeigen. Ohne Auswahl: „Klicke eine Figur in der Welt an, um ihre Eigenschaften zu sehen.“ Mit Auswahl: die vorhandene Objektkarte zeigen. Für den ersten Schritt reichen Zähler und Auswahl; eine vollständige Live-Liste ist dafür nicht nötig.
- Die Karte auf breiten Bildschirmen beim Wechsel der beiden Reiter am selben Ort lassen. In der schmalen Weltansicht die Eigenschaften weiter unter der Welt anbieten. Den Hinweis „unten erscheinen ihre Eigenschaften“ in der zweiten Aufgabe entsprechend anpassen.
- Den Zusammenhang in beide Richtungen zeigen: Bei `schiff` den Typ `Raumschiff` als separaten Sprung zur eigenen Klasse anbieten. An der Klasse **Im Code: schiff** zum Eintrag zurückführen. Nur eindeutige Zuordnungen verlinken. Eine Codezeile kann in einer Schleife viele Figuren erzeugen; den Laufzeitzähler nicht als Zahl der Variablen ausgeben.

Belege: [Einstiegsaufgabe](../../src/templates/krabbe/scenario.de.json#L6), [Objektauswahl](../../src/ui/ProjectView.tsx#L212), [Position der Eigenschaften](../../src/ui/ProjectView.tsx#L521), [Figurenkarte](../../src/ui/project/ClassPanel.tsx#L216), [Weltraum](../../src/templates/weltraum/main.py#L7).

### 2. Den Unterschied zwischen „für alle“ und „nur für dieses Objekt“ zeigen

Dieselbe Absicht heißt in den Klassen-Schnellaktionen „Ereignis hinzufügen …“, im Klassenmenü und am Objekt „Reagieren auf …“. Der wichtigere Unterschied bleibt implizit: Die Klasse erhält eine Methode, das Objekt eine registrierte Funktion.

- Überall **Ereignis hinzufügen …** verwenden. Im Dialog das Ziel vor der Auswahl nennen: **Für alle Figuren der Klasse Raumschiff** oder **Nur für schiff**. Bei Weltklassen entsprechend „Für die Klasse Weltraum“.
- Bestehende Ereignisse mit ihrer Bedeutung beginnen lassen: **In jedem Schritt** · `act`. Die genaue Registrierung wie `@schiff.register` als zweite Information erhalten. Bei unbekannten Funktionen den Python-Namen zeigen, statt eine Bedeutung zu erraten.
- Für denselben Kostümdialog nicht einmal „Aussehen …“ und einmal „Kostüm ändern …“ schreiben. **Kostüme bearbeiten …** passt auch zu mehreren Bildern.

Belege: [Klassenmenü](../../src/ui/project/ClassPanel.tsx#L155), [Schnellaktionen](../../src/ui/project/ClassPanel.tsx#L208), [Objektzeilen](../../src/ui/project/ObjectPanel.tsx#L39), [Ereignisse einfügen](../../src/ui/ProjectView.tsx#L277), [vorhandene Ereignistexte](../../src/i18n/engine.de.ts#L83).

### 3. Auf schmalen Bildschirmen den Codesprung sichtbar machen

Bis 900 px ist nur ein Bereich sichtbar. Ein Klick auf ein Objekt wechselt zum Editor. Ein Klick auf eine Klasse oder Methode öffnet die Datei, lässt aber die Seitenleiste sichtbar. Selbst **Quelltext öffnen** benutzt diesen Weg. Der Zugang zu beiden Reitern heißt auf kleinen Geräten zudem **Dateien**.

**Vorschlag:** Den äußeren Bereich **Projekt** nennen, den inneren Reiter **Dateien** behalten. Namen von eigenen Klassen, Methoden, Attributen und Objekten springen einheitlich zum sichtbaren Code. **⋯** öffnet Aktionen, ohne die Ansicht zu wechseln. Die Schnellaktionen müssen darüber weiterhin erreichbar sein. Bei Bibliotheksklassen ohne Projektdatei stattdessen zur passenden Referenz führen oder den Namen nicht als Sprung darstellen.

Belege: [Einzelansicht](../../src/style.css#L468), [Objektsprung](../../src/ui/ProjectView.tsx#L461), [Klassensprung](../../src/ui/project/ClassPanel.tsx#L135), [Bereichsname](../../src/i18n/de.ts#L405).

## Danach: Übersicht und Rückmeldung

- **Klassen ohne seitliches Suchen erreichen.** Für `Spielfeld → World`, `Krabbe → Circle`, `Wurm → Circle` und `Circle → Actor` ergibt `layoutModel` schon ohne Mitglieder 535 px Breite mit Details und 530 px ohne. `Wurm` beginnt bei x = 367 px, die Standardseitenleiste ist 380 px breit. „Details“ auszuschalten löst das Problem nicht. Eine kompakte **Liste | Diagramm**-Umschaltung anbieten. Die Liste zeigt zuerst eigene Klassen, darunter aufklappbare Mitglieder. Im Diagramm **Attribute und Methoden** statt „Details“ schreiben und `… +3` als **3 weitere anzeigen** bedienbar machen. [Layout](../../src/uml/layout.ts#L116) · [Breite](../../src/style.css#L314) · [abgeschnittene Listen](../../src/uml/UmlDiagram.tsx#L112)
- **Laden ist kein leeres Projekt.** Die Objektliste zeigt bei null Einträgen immer „Noch keine Objekte …“, auch wenn die Analyse noch nicht fertig ist. Erst nach erfolgreicher Analyse das Beispiel zeigen. Bei nicht verfügbarer Analyse den Grund nennen. Bei Klassen nicht „Neue Klasse …“ empfehlen, wenn die Schaltfläche für den Projekttyp deaktiviert ist. [Modellstatus](../../src/uml/useModel.ts#L31) · [Objektliste](../../src/ui/project/ObjectPanel.tsx#L20) · [Klassenanlage](../../src/ui/project/ClassPanel.tsx#L182)

## Kurzer Praxistest vor der Umsetzung

Ohne die Reiternamen vorzusagen, mit Lernenden drei Aufgaben durchführen. Notieren, wo sie zuerst klicken, ob sie Hilfe brauchen und welche Wirkung sie vor dem Bestätigen erwarten.

1. **Krabbe:** „Setze eine Krabbe und einen Wurm. Zeige mir, wie viele Würmer die Krabbe gefressen hat. Warum steht in `main.py` nur `welt`?“
2. **Weltraum:** „Zeige, wo du eine Reaktion nur für `schiff` ergänzen würdest. Wo für alle Raumschiffe?“ Die beiden Ziele müssen vor dem Einfügen unterscheidbar sein.
3. **Bei 800 px Breite:** „Öffne `Krabbe.fressen`, dann die Stelle, an der `welt` entsteht.“ Beide Sprünge sollen direkt die richtige Codezeile zeigen, ohne einen zweiten Wechsel zum Editor.
