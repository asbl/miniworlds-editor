# Import von Schülerprojekten: Klassen in eigene Dateien überführen (Prüfung, Plan und Umsetzung)

Stand: 2026-12-02. Geprüft, ob ein importiertes Schülerprojekt in die Projektform mit `project.toml` und
**einer Klasse pro Datei** überführt werden kann — beim Import (optional) und **nachträglich**, nachdem die
Klasse schon damit gearbeitet hat. Ergebnis: machbar, ohne Backend- und ohne Engine-Änderung. Der Algorithmus
existierte bereits als einmaliges Skript; er ist jetzt im Editor, die Abweichungen zur ersten Fassung des Plans
stehen in den Abschnitten 4 und 8.

## 1. Kurzantwort

- **Vor der Umsetzung**: Jeder Import landete als *Einzeldatei*- bzw. *sonstiges* Projekt (`legacy`/`other`). Das
  UML-Diagramm **zeigt** die Klassen aus `main.py` an, aber alle Werkzeuge, die eine Klassendatei voraussetzen,
  sind für diese Projekte abgeschaltet (Neue Klasse, Umbenennen, Unterklasse, Bild/Kostüm/Bedienfeld am
  Klassenrand). Genau das nimmt der Umwandlung den Sinn: Die Schüler sehen ein Diagramm, können es aber nicht
  benutzen.
- **Der Umbau selbst ist gelöst**: [scripts/split_scenarios.py](../scripts/split_scenarios.py) teilt eine
  `main.py` in `classes/<Name>.py` plus eine `main.py`, die alle Klassen importiert; es hat die Vorlagen unter
  [src/templates/](../src/templates) so erzeugt. Es läuft aber nur offline, ist Python und nicht erreichbar aus
  der App.
- **Vorschlag**: ein reines TS-Modul `src/project/split.ts` (Lezer, wie `renameClass.ts`), ein schreibendes
  `src/project/convert.ts`, ein Häkchen im Import, ein Menüpunkt „In Klassen pro Datei umwandeln (experimentell) …“. Rund
  3 Tage, kein Engine-Versionszwang, kein Backend-Eingriff.

## 2. Ausgangslage vor der Umsetzung

Die Fundstellen sind mit Symbolen statt Zeilennummern angegeben: Zeilen verrutschen, Namen nicht.

| Was | Wo | Verhalten |
|---|---|---|
| Import ZIP | [projectOps.ts](../src/ui/projectOps.ts) · `importProjectZip` | schreibt die Dateien wie sie sind; eine mitgelieferte `project.toml` bleibt erhalten |
| Import Ordner | [projectOps.ts](../src/ui/projectOps.ts) · `importProjectFolder` | dito, ein Hinweis nur, wenn keine `main.py` gefunden wird |
| Import lose Dateien | [projectOps.ts](../src/ui/projectOps.ts) · `importProjectFiles` | eine einzelne `.py` wird `main.py`, mehrere behalten ihre Namen — nie umgewandelt |
| Projektform | [manifest.ts:18](../src/project/manifest.ts) | `project` nur, wenn `project.toml` da ist; sonst `legacy` (nur `main.py`) oder `other` |
| Klassenmodell | [useModel.ts](../src/uml/useModel.ts) · `useClassModel`, [runner.py](../src/runtime/runner.py) · Anfrage `model` | liest **alle** `.py` und ruft `class_model.analyze`; Klassen in `main.py` erscheinen im Diagramm |
| Diagramm-Werkzeuge | [ClassPanel.tsx](../src/ui/project/ClassPanel.tsx), [Sidebar.tsx](../src/ui/project/Sidebar.tsx) | „Neue Klasse“, „Klasse umbenennen“, „Neue Unterklasse“ nur bei `kind === 'project'` |
| Startreiter | [ProjectView.tsx](../src/ui/ProjectView.tsx) · Startreiter | bei `legacy`/`other` öffnet die Seitenleiste die **Dateien**, nicht das Diagramm |
| Klassen helfen | [classes.ts:20](../src/project/classes.ts) | `classPath`, `importLine`, `addImport` — die Bausteine für „eine Klasse pro Datei“ gibt es schon |
| Umbau-Rezept | [split_scenarios.py](../scripts/split_scenarios.py) | offline, `ast`-basiert, lehnt Zyklen ab, committete Ergebnisse dienen als Soll-Vergleich |

**Die Lücke ist also nicht das Diagramm, sondern die Projektform.** Ohne `project.toml` + `classes/` fehlt
jedes Werkzeug, das eine Klassendatei voraussetzt; `PLAN.md` (§1) hat „Altprojekt = eine `main.py`, wird nie
automatisch migriert“ bewusst so festgelegt. Dieser Plan hält daran fest: umgewandelt wird **nur auf Anstoß**,
nie im Hintergrund.

## 3. Anforderungen

1. Beim Import eines Schülerprojekts **optional** die Umwandlung mitlaufen lassen (Häkchen, gemerkte Wahl).
2. Dieselbe Umwandlung **nachträglich** auf ein bereits benutztes Projekt anwenden — auch wenn die Schüler
   schon gestartet haben und seither Klassen in `main.py` dazugekommen sind.
3. Nach der Umwandlung: `project.toml`, `classes/<Name>.py` je Klasse, Importe in `main.py`, Diagramm voll
   bedienbar, Programm läuft unverändert.
4. Kein Datenverlust: nichts schreiben, was nicht vollständig geprüft ist; Verlaufsstand vorher; Fehlerfall
   lässt das Projekt unangetastet.
5. Kein Eingriff in Engine, Backend oder LTI-Dienst; funktioniert auch ohne laufendes Python (Import ist oft
   der erste Schritt im leeren Browser).

**Nicht-Ziele:** automatische Migration bestehender Projekte; Umwandeln von `legacy` ohne Klassenteilung
(`project.toml` allein bringt nichts); Umbau von Objekte-Projekten im Sinne der Objekte-Ansicht; Änderungen an
`src/embed/`, `src/share/`, `src/play/`; Python-Fassung im Runner.

## 4. Splitregeln (Vertrag)

Übernommen aus `scripts/split_scenarios.py`, ergänzt um die Fälle, die dort nicht vorkommen (das Skript kennt
nur Vorlagen, keine gewachsenen Schülerdateien):

1. **Nur die Startdatei**: umgewandelt werden die Klassen der Startdatei des Projekts (`main.py`, oder was
   `project.toml` als `entry` nennt). Weitere Dateien der Wurzel (`helfer.py`) bleiben unangetastet — Klassen
   darin wandern nicht mit, sonst müsste man Attributzugriffe wie `helfer.Figur` umschreiben. Gibt es
   `classes/<Name>.py` schon, bleibt die Klasse in der Startdatei (Grund `existing-file`).
2. **Eine Datei pro verschiebbarer Klasse**: Die Klassendatei erhält benötigte Importe einschließlich
   vorhandener Klassendateien, früherer eigener Klassen und `__future__`-Anweisungen.
3. **Die Startdatei behält ihre Reihenfolge**: Anstelle jeder verschobenen Definition steht an derselben
   Position ihr Import. Docstrings, Kommentare, Literale, Importe und Anweisungen um die Definition
   herum bleiben erhalten.
4. **Unklare Abhängigkeiten**: Ein Import oder eine Klasse, die erst später im Programm vorkommt, wird
   nicht vorgezogen. Verwendungen des ursprünglichen Modulkontexts und mehrdeutige Bindungen lassen die
   Klasse an ihrem Platz. Die Namensprüfung ist konservativ, etwa bei einer lokalen Variable, deren Name
   auch auf Modulebene existiert.
5. **Zyklus bleibt zusammen**: brauchen sich zwei Klassen gegenseitig, bleiben sie beide in der Startdatei
   (Grund `cycle`, der Bericht nennt den Pfad `A → B → A`), der Rest zieht um. In einer Datei funktioniert ein
   solcher Zyklus, auf zwei Module verteilt nicht — deshalb bleibt er liegen, statt die Umwandlung zu
   verweigern (so wollte es die erste Fassung dieses Plans).
6. **Bleibt in `main.py`**, wenn die Klasse etwas von der Modulebene benutzt, das keine Klasse und kein Import
   ist (Konstante, Hilfsfunktion) — `classes/X.py` dürfte nicht `from main import …` schreiben, weil `main.py`
   die Klassen importiert (Zirkelimport). Ebenso bleibt eine Klasse, die von einer bleibenden Klasse erbt oder
   sie benutzt (Abschluss über die Abhängigkeiten).
7. **Bleibt**, jeweils mit Grund im Bericht: Klassen, die nicht auf der obersten Ebene stehen (`if`, `try`,
   Funktion); mehrfach definierte Namen (die letzte Definition gewinnt, also bleiben beide); Namen, die als
   Dateiname nicht taugen (alles außerhalb `[A-Za-z_][A-Za-z0-9_]*`, Prüfung wie
   [classes.ts:16](../src/project/classes.ts) — deckt Umlaute und Schlüsselwörter ab).
   Eine **verschachtelte** Klasse in einer umziehenden Klasse zieht dagegen mit: sie gehört zu ihrer Klasse
   und funktioniert am neuen Ort genauso.
8. **Dekoratoren wandern mit** (Spanne vom ersten `@` bis zum `class`-Ende).
9. **Alles oder nichts**: enthält eine beteiligte Datei einen Syntaxfehler, wird nichts geschrieben; die
   Meldung nennt die Datei. Sonst könnte ein halb umgebautes Projekt den Schülercode verlieren.
10. **Form**: Außerhalb der ersetzten Klassendefinition bleiben auch Leerzeilen und Zeilenenden erhalten.
    Die neu erzeugte Datei endet mit einem Zeilenumbruch.

## 5. Entwurf

### 5.1 `src/project/split.ts` — reine Funktion, kein Browser, keine Engine

```ts
export type StayReason = 'module-level' | 'cycle' | 'nested' | 'duplicate' | 'name' | 'syntax' | 'existing-file'

export interface SplitResult {
  ok: boolean
  /** Vollständige neue Projekttexte, wenn ok (sonst leer). */
  files: Record<string, string>
  moved: { name: string; from: string; to: string }[]
  stayed: { name: string; from: string; reason: StayReason }[]
  problems: { file: string; name?: string; reason: StayReason; detail?: string }[]
}

export function splitClasses(texts: Record<string, string>): SplitResult
```

- Parser: `@lezer/python` (`parser.parse(...).cursor()`), wie in
  [renameClass.ts](../src/project/renameClass.ts) — schon eine Abhängigkeit, läuft ohne Python, in Vitest
  prüfbar, unabhängig von der miniworlds-Version.
- **Warum nicht `class_model`?** Es liefert nur `line`/`end_line`, `bases`, Methoden — aber nicht „welche Namen
  benutzt die Klasse“, „welche Importe braucht sie“, „was steht auf der Modulebene dazwischen“. Das wäre eine
  Erweiterung in einem anderen Repo, versionsabhängig (`class_model` fehlt in älteren Versionen, dort fällt das
  Diagramm heute auf `unsupported`). Der Editor soll auch dann umbauen können, wenn die Engine noch lädt.
- Klassenspannen aus den Lezer-Knoten (`ClassDefinition`, davor liegende `Decorator`), Nicht-Klassen-Knoten der
  Modulebene verbatim in `main.py` — Kommentare bleiben dadurch erhalten.

### 5.2 `src/project/convert.ts` — schreiben, mit Netz

- Der Editor speichert offene Änderungen vor der Vorschau. Die Umwandlung prüft den bestätigten Stand
  unter derselben Projektsperre, die auch Autosave benutzt. Bei Abweichungen erscheint eine neue Vorschau.
- Ist Verlaufsspeicher verfügbar, wird vor der ersten Änderung ein Stand mit dem Grund
  `before-split` geschrieben. Die Rückgängig-Zusage hängt am Erfolg dieser Sicherung.
- **Manifest übernehmen, nicht neu erfinden**: `name`, `entry` (bei `legacy` ist das `main.py`), und
  `miniworlds`/`packages` aus `loadSettings` für Altprojekte
  ([settings.ts:43](../src/project/settings.ts)) — sonst verlöre ein Projekt seine gepinnte Engine-Version und
  seine Pakete. Geschrieben mit `serializeManifest` ([manifest.ts](../src/project/manifest.ts)).
- **Reihenfolge und Atomarität**: Klassendateien → `main.py` → `project.toml`, alles in einem
  `fs.exclusive`-Block; scheitert ein Schritt, werden die vorher gehaltenen Texte zurückgeschrieben.
- **Durch den beobachteten `fs`**, nicht daran vorbei: bei Serverprojekten setzt
  [BackendProjects](../src/backend/projects.ts) so den Entwurf und synchronisiert; ein Schreibzugriff am
  Beobachter vorbei würde still verloren gehen. Danach `refresh()` (Dateiliste) und `classModel.refresh()`,
  offene Tabs über `session.reload(path)`.
- Kein `store.remove`, kein neues Projekt, kein Namenswechsel.

### 5.3 Weg A: beim Import

- Die vier Importwege ([projectOps.ts](../src/ui/projectOps.ts)) bekommen `options?: { split?: boolean }`.
- Häkchen in der Importhilfe ([Welcome.tsx:29](../src/ui/welcome/Welcome.tsx)): „Klassen in eigene Dateien
  aufteilen (experimentell)“; Feldtyp `checkbox` gibt es
  ([dialogs.tsx:8](../src/ui/dialogs.tsx)). Die Wahl wird in den Einstellungen gemerkt
  ([preferences.ts](../src/ui/preferences.ts)). Ohne gespeicherte Wahl ist das Kästchen **aus**.
- Ohne bekannte Startdatei wird eine einzelne Python-Datei direkt gewählt. Bei mehreren Dateien kann
  man die Startdatei im Importdialog auswählen.
- Die Dateien werden zuerst importiert. Bei aktivierter Option folgt auch bei Drag & Drop eine Vorschau
  mit eigener Bestätigung. Beim Abbrechen oder bei einem Fehler bleibt das importierte Projekt verfügbar.

## 5.4 Weg B: nachträglich

- Menü **Projekt** → „In Klassen pro Datei umwandeln (experimentell) …“, direkt unter „Programm importieren – wie?“
  ([App.tsx](../src/ui/App.tsx) · Menü Projekt).
- Der Befehl gilt für beschreibbare Einzel- und Mehrdatei-Projekte. Für eine laufende gemeinsame
  Bearbeitung muss die Sitzung vor der Umwandlung beendet werden.
- **Vorschau statt Überraschung**: ein Dialog listet vor dem Schreiben „zieht um: `Spieler` → `classes/Spieler.py`“
  und „bleibt: `Welt` (benutzt `HINTERGRUND` aus der Modulebene)“, dazu ob `project.toml` angelegt wird. Erst
  „Umwandeln“ schreibt. Kein Automatismus, keine Umwandlung im Hintergrund.
- Nach Erfolg bietet der Dialog „Umwandlung rückgängig machen“ an. Die Aktion setzt nur die Dateien
  der Umwandlung zurück und prüft unter der Projektsperre, ob sich eine dieser Dateien inzwischen
  geändert hat. Für eine spätere Wiederherstellung gibt es im Verlauf den Eintrag „Vor dem Umwandeln“.

## 6. Risiken und Grenzfälle

| Fall | Verhalten |
|---|---|
| Zwei Klassen importieren sich gegenseitig | Beide bleiben, Meldung mit Zyklus |
| Klasse nutzt Modul-Konstante/-Funktion | bleibt in `main.py` (Grund im Bericht) |
| Klasse erbt von einer bleibenden Klasse | bleibt ebenfalls (sonst `from main import …`) |
| Objekte-Projekt (`spieler = Spieler()` oben) | Erzeugung bleibt in `main.py`, Klassenimporte stehen an den ursprünglichen Definitionsstellen |
| `if __name__ == "__main__":` | bleibt unverändert in `main.py` |
| Verschachtelte Klasse, Klasse in `if`-Block | bleibt |
| Umlaut-/Schlüsselwortname | bleibt (Dateiname/Import wären ungültig) |
| Datei mit Syntaxfehler | Abbruch, nichts wird geschrieben |
| `classes/` existiert schon | Betroffene Klassen bei Zielkollisionen stehen lassen |
| Gepinnte Version und Pakete | wandern aus den Altprojekt-Einstellungen in `project.toml` |
| Umwandlung bei laufendem Programm | erlaubt; nach dem Schreiben greift der normale Auto-Reload |
| Serverprojekt (Backend) | derselbe Weg über den beobachteten `fs`, Änderung wird als Entwurf synchronisiert |
| Gemeinsames Bearbeiten (`collab`) | Sitzung vor der Umwandlung beenden, damit keine entfernten Änderungen überschrieben werden |
| Sehr große Datei (hunderte Klassen) | Regeln greifen weiter; Grenze erst messen, wenn es auftritt |

## 7. Tests

| Ebene | Datei | Inhalt |
|---|---|---|
| Vitest, Regeln und Vorlagen | [split.test.ts](../src/project/split.test.ts) | Importe, Abhängigkeiten, Begrenzungen, Reihenfolge und unveränderte Quelltextbereiche |
| Vitest, Schreiben | [convert.test.ts](../src/project/convert.test.ts) | Versions- und Paketübernahme, Verlauf, veraltete Vorschau und Rollback unter Projektsperre |
| Vitest, Import | [projectOps.import.test.ts](../src/ui/projectOps.import.test.ts) | Auswahl der Startdatei, Bestätigung und Erhalt des Imports bei Fehlern |
| Chromium in CI | [test/split.py](../test/split.py) | Import und nachträglicher Split, Diagramm, Python-Ausgabe vor und nach dem Split |
| Chromium in CI | [test/robustness.py](../test/robustness.py) | Speicherfehler, Wiederholung, Notexport, abgebrochener Reload und Boot-Timeout |

## 8. Reihenfolge und Aufwand

| Schritt | Inhalt | Aufwand | Stand |
|---|---|---|---|
| 0 | Prüfung, dieses Dokument | – | erledigt |
| 1 | `src/project/split.ts` + Vitest inkl. Vorlagen-Soll-Vergleich | 1 Tag | **umgesetzt** |
| 2 | `src/project/convert.ts` (Verlauf, Manifest, atomar) + Vitest | 0,5 Tag | **umgesetzt** |
| 3 | Menüpunkt, Vorschau-Dialog, Texte DE/EN, `before-split` im Verlauf | 0,5 Tag | **umgesetzt** |
| 4 | Häkchen im Import (alle Wege und Drag & Drop), gemerkte Wahl, Hinweistext | 0,5 Tag | **umgesetzt** |
| 5 | `test/split.py`, Abschnitt in `PLAN.md` | 0,5 Tag | **umgesetzt** |

Summe rund 3 Tage; Schritt 1 und 2 sind ohne Oberfläche und ohne Engine prüfbar, der Browser-Test deckt den
ganzen Weg ab. Bewusst offen: ein Sammel-Umwandeln für eine ganze Klasse (viele Projekte auf einmal) — dafür
fehlt derzeit der Ort, an dem eine Lehrkraft mehrere Projekte nebeneinander sieht.

## 9. Entscheidungen (getroffen)

1. **Häkchen standardmäßig aus**, gemerkt pro Browser (`preferences.splitImport`). Eine Vorschau folgt vor dem Schreiben.
2. **Der nachträgliche Weg gilt auch für Mehrdatei-Projekte**, auch für eines mit `project.toml`, in dem später eine
   Klasse in der Startdatei entstanden ist. Kein Automatismus, immer über den Menüpunkt mit Vorschau.
3. **`scripts/split_scenarios.py` bleibt**, es erzeugt die Vorlagen; der Soll-Vergleich in Abschnitt 7 hält
   beide Fassungen zusammen.
4. **Bericht als Liste** im Vorschau-Dialog, mit dem Grund je Klasse — die Begründung ist die eigentliche
   Erklärung für die Lehrkraft.
5. **Nur die Startdatei** wird geteilt (Regel 1); weitere Wurzeldateien bleiben, wie sie sind.
