# Nachprüfung der Bildauswahl

Geprüft wurden die Korrekturen am Bilddialog, Pixel-Editor und Kostümdialog aus dem [ersten Audit](report.md) sowie die dazugehörigen Browsertests. Die folgenden Fälle wurden im lokalen Chromium-Build reproduziert.

## P2 — Erneute Bibliotheksauswahl kann eine leere Datei übernehmen

Beim ersten Speichern von **Wiese** wurde ein einmaliger Schreibfehler simuliert. Der Dialog zeigte die Fehlermeldung. Ein zweiter Klick übernahm `images/wiese.png` als Hintergrund, obwohl die Datei weiterhin 0 Byte groß war. Das Browser-Dateisystem legt den Dateieintrag vor dem Schreibvorgang an. Bei der Wiederholung genügt der Bibliotheksauswahl die Existenz des Eintrags und sie überspringt das Schreiben.

Leere Platzhalter beim Wiederholen neu schreiben. Gültige bestehende Projektbilder unter demselben Namen sollen dabei erhalten bleiben. [ImageDialog.tsx:97](../../src/ui/ImageDialog.tsx#L97) · [opfs.ts:53](../../src/workspace/opfs.ts#L53)

## P3 — Abbruch nach einem Schreibfehler hinterlässt ein leeres Projektbild

Bei einer neuen Zeichnung blieb der Pixel-Editor nach dem simulierten Schreibfehler wie vorgesehen offen. Nach **Abbrechen** stand jedoch eine 0-Byte-Datei namens `gezeichnet.png` in den Projektbildern. Beim erneuten Öffnen war sie sichtbar und als unlesbar gesperrt. Der reservierte Pfad wird beim nächsten Zeichenvorgang zurückgesetzt und der leere Dateieintrag bleibt bestehen.

Den leeren Eintrag bei fehlgeschlagenen Neuanlagen bereinigen oder erst nach erfolgreichem Schreiben verfügbar machen. Die Wiederholung im offenen Pixel-Editor soll dabei weiterhin möglich sein. [ImageDialog.tsx:136](../../src/ui/ImageDialog.tsx#L136) · [ImageDialog.tsx:221](../../src/ui/ImageDialog.tsx#L221)

## P2, bereits vorhanden — Pixel-Editor überschreibt JPEG mit PNG-Daten

Ein echtes JPEG namens `foto.jpg` wurde über **Bild bearbeiten** geöffnet und mit **Verwenden** gespeichert. Danach hatte dieselbe Datei eine PNG-Signatur. Der Python-Code verwies weiterhin auf `images/foto.jpg`. Die Konvertierung überschreibt das ursprüngliche JPEG und lässt Dateiendung und Inhalt auseinanderlaufen.

Beim Bearbeiten anderer Formate eine neue PNG-Datei anlegen und diese übernehmen. [PixelEditor.tsx:11](../../src/ui/PixelEditor.tsx#L11) · [ImageDialog.tsx:231](../../src/ui/ImageDialog.tsx#L231)

## P3 — Der CI-Browsertest wartet an zwei Stellen auf keinen Zwischenzustand

Zwei Wiederholungen der bestehenden Chromium-Suite scheiterten an verschiedenen Prüfungen. Ein Lauf las das Canvas direkt nach dem Klick und erhielt noch den vorherigen Bildstand. Ein anderer sendete Escape direkt nach Enter, bevor der verschachtelte Bilddialog modal war. Escape schloss dabei den Kostümdialog.

Vor Escape auf den geöffneten Bilddialog und vor dem Bildvergleich auf das Neuzeichnen warten. Mit diesen Wartepunkten lief eine temporäre Kopie des Tests vollständig durch. [test/images.py:47](../../test/images.py#L47) · [test/images.py:63](../../test/images.py#L63)

## Testabdeckung

Die bestehende Prüfung simuliert einen Schreibfehler beim Überschreiben eines vorhandenen PNG. Die drei oben beschriebenen Abläufe fehlen in der Suite. TypeScript-Prüfung und `git diff --check` waren erfolgreich. [test/images.py:55](../../test/images.py#L55)
