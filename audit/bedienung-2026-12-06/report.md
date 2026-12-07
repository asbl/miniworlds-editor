# Audit des Bedienungs-Durchgangs

Datum: 6.12.2026. Geprüft wurden die beiden Commits über dem gemergten Stand (`origin/main` auf `c0c9f89`, Merge von
PR #21): `e2480da` (Dialoge geben den Fokus zurück, Menüs bleiben im Fenster, Hinweise gestapelt, `pointercancel`
löst die Taste) und `9b2bdc6` (Projektmenü entscheidet über die Verbindung statt über übersetzte Beschriftungen).
Branch `audit/gesamt-2026-12-06`.

Vorgehen: Lesedurchgang über den vollständigen Diff beider Commits, jeder verdächtige Punkt im Browser nachgestellt
(Chromium gegen einen frischen Build, `vite preview --port 4173`), dazu alle automatisierbaren Prüfungen
(siehe [verifikation.md](verifikation.md)). Anschließend die zwölf Browsersuiten, die Dialoge, Menüs, Spalten und
Eingabe berühren, neu gefahren.

## Ergebnis

**Ein P1**, und zwar der Fehler, den genau dieser Umbau erzeugt: Der Python-Einstellungsdialog öffnete nicht mehr.
Dazu zwei P2 (der eingebettete Editor konnte kein Programm mehr starten; die Fokusrückgabe überschrieb ein gewolltes
Fokusziel) und ein P3 (eine abgebrochene Zeigergeste meldete die falsche Taste). Alle behoben, zu jedem eine Prüfung,
die gegen die alte Fassung fehlschlägt.

Der Durchgang selbst ist in Ordnung: Die elfteilige Umstellung auf einen Hook, die feste Positionierung der Menüs,
die gestapelten Hinweise und die gemessenen Spaltenbreiten halten, was der Commit-Text verspricht.

## P1 — behoben

### Der Python-Einstellungsdialog öffnete nicht mehr

`useModalDialog` öffnete das `<dialog>` in einem Effect ohne Abhängigkeiten, also nur beim Einhängen der Komponente.
[ProjectToolbar.tsx](../../src/ui/project/ProjectToolbar.tsx) rendert sein `<dialog>` aber erst, wenn der Dialog offen
ist (`{pythonOpen && …}`): Beim Einhängen der Toolbar gibt es das Element noch nicht, `showModal()` lief nie, und ein
`<dialog>` ohne `open` ist `display: none`. Der Menüpunkt „Python …“ tat damit sichtbar nichts; Versionswahl,
„Python neu starten“ und „Pakete“ waren nicht erreichbar. Die vorherige Fassung hing an `[pythonOpen]` und gab den
Zustand nicht an den Hook weiter.

Nachgestellt im Browser (Menüpunkt geklickt): Element im DOM, aber `open === false`, nicht sichtbar, kein
`getBoundingClientRect`. Nach der Korrektur: `open === true`, sichtbar, 440 × 171 px.

Behoben: Der Hook nimmt den Zustand (`useModalDialog(open = true)`) und hängt an `[open]`. Die übrigen zwölf Dialoge
hängen ihre Komponente zusammen mit dem Dialog ein und bleiben beim Standard `true`. Neue Prüfungen in
[test/smoke.py](../../test/smoke.py): Der Dialog öffnet, ist `:modal`, schließt sich, und der Fokus kommt am
Projektmenü an.

## P2 — behoben

### Die einbettende Seite konnte kein Programm starten

Gefunden erst durch die CI, nicht im Lesedurchgang: `test/embed.py` scheiterte an sechs Prüfungen, und zwar schon auf
`e2480da` (nachgestellt in einem Arbeitsverzeichnis auf diesem Stand, `main` läuft durch). Nach einem `load` hängt
[EmbedApp](../../src/embed/EmbedApp.tsx) die Projektansicht neu ein (`key={revision}`); den Einsprung für `run` meldet
[ProjectView](../../src/ui/ProjectView.tsx) in einem `useEffect`, also erst nach dem ersten Bild. Die Seite schickt
`run` aber, sobald sie `loaded` gesehen hat — ein Wettlauf, den die zusätzliche Renderrunde des Durchgangs verliert:
Die Antwort war `run: the editor is not ready`, und das Programm startete nie.

Behoben: Die Anmeldung passiert in einem `useLayoutEffect`, also mit demselben Commit wie das Einbauen der Ansicht. Ein
`run`, das vor dem ersten `load` kommt, meldet weiterhin „nicht bereit“ — das ist die zugesagte Ausnahme, nicht der
Normalfall.

Lehre für dieses Audit: Die Suiten mit eigenem Server waren ausgelassen worden, weil sie „den Diff nicht berühren“.
`embed` tut es sehr wohl, weil die einbettende Seite dieselbe Projektansicht benutzt.

### Die Fokusrückgabe riss den Fokus an sich

Der Hook setzte beim Abbau unbedingt `opener.focus()`. Der Bausteindialog übergibt den Fokus beim Schließen aber
bewusst dem Editor; je nach Reihenfolge gewann die Fokusrückgabe. `test/blocks.py` scheiterte an
`expect(.cm-content).to_be_focused()` mit dem Ist-Wert `inactive`, danach an den Textprüfungen, weil die Tastatur
woanders landete.

Behoben: `close()` gibt den Fokus von sich aus zurück. Der Hook setzt ihn nur noch, wenn er wirklich verloren ging
(`document.activeElement` ist `<body>`). Damit bleiben „Schließen gibt den Fokus an den Knopf zurück“
([test/a11y.py](../../test/a11y.py)) und „an die Zeile, die den Dialog geöffnet hat“
([test/history.py](../../test/history.py)) grün, und der Editor behält ihn im Bausteindialog.

## P3 — behoben

### Eine abgebrochene Zeigergeste meldete die linke Taste

[runtime/input.ts](../../src/runtime/input.ts) hängte `pointercancel` an denselben Handler wie `pointerup` und
übersetzte `e.button`. Ein `pointercancel` meldet aber keine Taste (`button === 0`), also immer „links“: Ein
abgebrochener Rechts- oder Mittelklick-Drag ließ die gedrückte Taste im Programm hängen. Zusätzlich kam nach einem
regulären `pointerup` ein zweites `mouseup`, weil der abgebrochene Zeiger dieselbe Taste erneut meldete (im Test:
`mousedown, mouseup, mouseup`).

Behoben: Die gedrückten Tasten werden mitgeführt, `pointercancel` gibt genau diese frei und nur, wenn welche offen
sind. Neuer Unit-Test [input.test.ts](../../src/runtime/input.test.ts) mit fünf Fällen über einen
Canvas-Doppelgänger; gegen die alte Fassung schlagen zwei davon fehl (falsche Taste, doppeltes `mouseup`), der Test
ist also nicht leer.

[worldTools.ts](../../src/miniworlds/worldTools.ts) war nicht betroffen: Dort nimmt `pointerUp()` keine Taste und
`pointerDown` reagiert nur auf die linke.

## Testkorrektur

[test/blocks.py](../../test/blocks.py) prüfte die Tastaturhilfe so, wie das Menü sich vorher verhielt: Enter öffnet,
der Fokus bleibt auf dem Auslöser, Tab geht in den ersten Eintrag. Das Menü setzt den Fokus beim Öffnen jetzt selbst
auf den ersten Eintrag — das ist das Muster der ARIA-Praxis für Menüknöpfe und der Grund, warum
[test/a11y.py](../../test/a11y.py) weiter grün ist. Die Prüfung erwartet den Fokus deshalb direkt nach Enter und geht
dann mit Tab zur Erklärung. Der Ablauf bleibt derselbe: Hilfe per Tastatur lesen, ohne Code einzufügen.

## Geprüft, nichts gefunden

- **`position: fixed` für die Menüs:** Kein Vorfahre setzt `transform`, `filter`, `contain` oder `backdrop-filter`
  (nur Hover-Zustände einzelner Knöpfe und `.loading-banner`), das Menü hängt also wirklich am Fenster. Kein `<Menu>`
  liegt in einem `<dialog>`, sonst läge es unter dem Backdrop der Top-Layer.
- **Gemessene Spaltenbreiten** ([usePanelWidths.ts](../../src/ui/project/usePanelWidths.ts)): `widthStyle()` setzt nur
  gewählte Breiten, eine Spalte ohne Wahl hat also ihre Stylesheet-Breite. Die Messung liefert damit den echten
  Standard (auch die 340 px der mittleren Fenstergröße, geprüft in [test/layout.py](../../test/layout.py)) und nicht
  die bereits geklemmte Breite.
- **Hinweis-Stapel** ([App.tsx](../../src/ui/App.tsx)): höchstens zwei Hinweise, sortiert nach Dringlichkeit. Der
  Backup-Hinweis kann dadurch warten, geht aber nicht verloren (er hängt am Zustand); ein dauerhafter Hinweis („auch
  in einem anderen Tab offen“) und ein zweiter verdrängen ihn, bis einer verschwindet.
- **`pointercancel` in der Welt** ([worldTools.ts](../../src/miniworlds/worldTools.ts)): Eine abgebrochene Geste
  beendet das Ziehen, ohne eine Figur halb verschoben zu lassen.

## Bewusst nicht gemacht

- **Pfeil abwärts auf dem geschlossenen Menüknopf öffnet das Menü nicht.** Enter, Leertaste und Klick tun es; das
  Nachrüsten wäre klein, ändert aber das Tastaturverhalten an jeder der elf Menüstellen und braucht eigene Prüfungen.
- **`min-width: 200px`** der Menüs schlägt unter etwa 216 px Fensterbreite die Klemmung. Darunter ist der Editor
  ohnehin nicht benutzbar; [test/responsive.py](../../test/responsive.py) prüft ab 320 px.
- **Projektmenü nach Beschriftung filtern:** der Ausgangspunkt von `9b2bdc6`, dort schon behoben — hier nur
  mitgeprüft, weil der Commit zum Umfang gehört.

## Offen geblieben

Unverändert aus dem Gesamt-Audit vom 6.12.: Konsole ohne Zusammenfassen gleicher Zeilen, Fehler ohne
`/project/`-Frame, Nur-Lese-Verbindungen im Relay, wacklige Browsertests, Moodle-Abnahme LTI Schritt E, echte Geräte.
