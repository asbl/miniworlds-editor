# Editor in eine andere Seite einbetten (Moodle, Kursseite)

Der Editor lässt sich per `<iframe>` einbetten. Die Seite lädt ein Projekt hinein, bekommt Änderungen gemeldet, kann
die Dateien jederzeit abholen (z. B. um sie in Moodle als Abgabe zu speichern) und das Programm starten und stoppen,
während Konsole und Ergebnis bei ihr ankommen.

**Einbetten ist freigabepflichtig:** Der Editor bedient nur Seiten, die in `config.json` unter `embedOrigins` stehen (siehe „Sicherheit“). Ohne Eintrag ignoriert er alle Nachrichten.

```html
<iframe id="editor" src="https://editor.example.org/?embed=1" width="100%" height="700" allow="fullscreen"></iframe>
<script>
  const editor = document.getElementById('editor')
  const origin = 'https://editor.example.org'
  const send = (message) => editor.contentWindow.postMessage({ app: 'miniworlds-editor', ...message }, origin)

  window.addEventListener('message', (event) => {
    if (event.origin !== origin || event.data?.app !== 'miniworlds-editor') return
    const m = event.data
    if (m.type === 'ready') send({ type: 'load', id: 'start', files: { 'main.py': 'print("Hallo")\n' } })
    if (m.type === 'change') console.log('geändert:', m.paths)
    if (m.type === 'files') console.log('Abgabe', m.files)
    if (m.type === 'console') console.log(m.lines.map((line) => line.text).join('\n'))
    if (m.type === 'run-finished') console.log('fertig:', m.status, m.error ?? '')
  })
</script>
```

## Nachrichten

Jede Nachricht ist ein Objekt mit `app: 'miniworlds-editor'` und `type`. Ein optionales `id` (Text, höchstens 100 Zeichen) kommt in der Antwort zurück.

**Seite → Editor**

| `type` | Felder | Wirkung |
|---|---|---|
| `load` | `files`, `lang?` (`'de'`/`'en'`), `mode?` (`'program'`/`'miniworlds'`), `readOnly?` | Ersetzt das ganze Projekt. `files` ist `{ Pfad: Inhalt }`; Textdateien als String, Binärdateien (Bilder) als `{ base64: '…' }`. Dateien, die nicht mitgeschickt werden, verschwinden. |
| `get-files` | – | Antwortet mit `files`; ungespeicherte Eingaben werden vorher übernommen. |
| `run` | – | Startet das Programm wie der Startknopf (ungespeicherte Eingaben werden vorher gespeichert, die Startdatei wird wie gewohnt gewählt). Antwort: `run-started` und später `run-finished`. |
| `stop` | – | Stoppt das laufende Programm; der zugehörige Lauf endet mit `run-finished` und `status: 'stopped'`. |

`load` ist alles oder nichts: Wird eine Datei abgelehnt (Pfad, Größe, ungültiges Base64), bleibt das bisherige Projekt unverändert. Nachrichten werden nacheinander abgearbeitet.
`run` blockiert diese Reihenfolge nicht: ein `stop` kommt auch während eines laufenden Programms an.

**Editor → Seite**

| `type` | Felder | Bedeutung |
|---|---|---|
| `ready` | `apiVersion`, `capabilities` | Der Editor hört zu (kommt einmal beim Start). Erst danach `load` senden. Meldet `apiVersion: 1` und `capabilities: ["read-only-preview", "run", "task-progress"]`, damit die Seite einen zu alten Editor abweisen kann (`run` bzw. `task-progress` fehlt dort). |
| `loaded` | `id?` | `load` wurde angewendet. |
| `files` | `id?`, `files` | Alle Projektdateien (Antwort auf `get-files`). |
| `submit` | `files`, `tasks` | Die Person hat „Abgeben“ gedrückt (der Knopf erscheint nur mit `?embed=1&submit=1`). Enthält alle Projektdateien wie `files` sowie den Aufgabenfortschritt wie `task-progress`; ungespeicherte Eingaben sind vorher übernommen. Die Seite speichert sie, z. B. als Moodle-Abgabe. |
| `change` | `paths` | Diese Dateien haben sich geändert. Nur ein Hinweis ohne Inhalt: vor dem Abgeben oder Wegnavigieren immer `get-files` aufrufen. Das übernimmt auch Eingaben, die noch nicht gespeichert sind. |
| `task-progress` | `tasks` | Liste der Projektaufgaben mit `{ index, text, done, hasCheck }`. Kommt nach jedem `loaded` (auch mit leerer Liste) und erneut, wenn sich `miniworlds.json` bzw. `greenfoot.json` ändert. `done` ist der im Projekt gespeicherte Haken; `hasCheck` sagt, ob eine automatische Prüfung hinterlegt ist. Nur bei gemeldeter Capability `task-progress`. |
| `console` | `lines` | Programmausgabe, so wie sie kommt: `[{ kind, text, repeat? }]`, `kind` ist `stdout`, `stderr`, `system`, `input` oder `hint` (Tipp des Editors). Kommt in Bündeln (bis 200 Zeilen), nicht pro Zeile; die letzte Ausgabe steht vor `run-finished`. Druckt ein Programm dieselbe Zeile wiederholt, steht sie als ein Eintrag mit `repeat` (zum Zeitpunkt des Sendens gezählt; bereits gesendete Zeilen werden nicht erneut geschickt). |
| `run-started` | `id?` | Das Programm läuft wirklich. Kommt nicht, wenn es nicht starten konnte (dann nur `run-finished` mit `notstarted`). |
| `run-finished` | `id?`, `status`, `error?`, `ms` | Wie der Lauf endete: `ok`, `error` (Traceback in `error`, gekürzt auf 4000 Zeichen), `stopped` oder `notstarted` (nichts lief, `error` sagt warum). `ms` ist die Laufzeit. `id` ist die der `run`-Nachricht. |
| `error` | `id?`, `message` | Eine Nachricht wurde abgelehnt (ungültiger Pfad, zu viele oder zu große Dateien, zweiter `run` während eines Laufs, …). |

Grenzen wie beim ZIP-Import: höchstens 5000 Dateien und 150 MB; Pfade ohne `..`. Das Projekt hat keinen Namen und keine Projektverwaltung;
ohne `load` startet der Editor nach 1,5 s mit einem leeren Startprojekt (so funktioniert die URL auch allein).

## Sicherheit

- Der Editor liest nur Nachrichten vom Fenster, das ihn einbettet (nicht von anderen Fenstern oder Tabs).
- Antworten gehen immer an den Ursprung (`event.origin`) der letzten gültigen Nachricht, nie an `*`. Solange die Seite nichts gesendet hat, geht nur `ready` hinaus
  (ohne Daten); `change` wartet, bis die Seite sich gemeldet hat. Ursprung `null` (iframe mit `sandbox` ohne `allow-same-origin`) wird abgelehnt.
- **Erlaubte Seiten:** `"embedOrigins": ["https://moodle.example.org"]` in `config.json`. Nur diese Ursprünge werden bedient, und nur bei ihnen meldet sich der Editor.
  **Ohne Eintrag, bei unlesbarer Datei oder falschem Typ (z. B. ein String statt einer Liste) darf niemand einbetten.** `["*"]` erlaubt jede Seite und muss ausdrücklich gesetzt werden.
- Das eingebettete Projekt liegt **nur im Arbeitsspeicher**, und die Sprache der Seite wird nicht als Einstellung des Besuchers gespeichert.
- **Grenze:** Python, das die einbettende Seite lädt, läuft mit den Rechten des Editor-Ursprungs. Dass es nicht an die gespeicherten Projekte des Besuchers kommt,
  liegt an der Speicher-Partitionierung moderner Browser für Drittanbieter-Frames (Chrome ab 115, Firefox, Safari), nicht an einer Sperre im Editor. Deshalb nur vertrauenswürdige Seiten freigeben,
  und ein Editor-Ursprung, der nichts anderes enthält (z. B. eine eigene Subdomain), ist die sicherste Wahl.
- Der Rahmen braucht keine besonderen Header (kein `COOP`/`COEP`); `Content-Security-Policy: frame-ancestors` auf dem Server des Editors kann die Einbettung zusätzlich auf Moodle beschränken.

## Aufgaben per Link (ohne Einbetten)

Auch ohne iframe lässt sich eine Aufgabe über die Adresse öffnen, z. B. als Link auf einer Kursseite:

| Parameter | Wirkung |
|---|---|
| `?template=krabbe` | legt ein Projekt aus einer mitgelieferten Vorlage an (`krabbe`, `sammler`, `pong`) |
| `?zip=https://…/aufgabe.zip` | lädt ein Projekt-ZIP (relative Adressen gelten ab dem Editor; fremde Server müssen CORS erlauben). Vorher fragt der Editor, ob dem Server vertraut wird |
| `&name=Aufgabe 1` | Name des Projekts |
| `&lang=de` / `en` | Sprache |

Derselbe Link öffnet das schon angelegte Projekt wieder, statt eine Kopie zu machen. Die Parameter verschwinden danach aus der Adresszeile. Nur `http(s)`-Adressen werden angenommen.

## Lauf starten und Ergebnis abholen

Der übliche Ablauf einer Aufgabe, die die Seite selbst bewertet:

1. `load` mit dem Projekt, dann auf `loaded` warten.
2. `run` mit einer eigenen `id` senden (z. B. `Prüfung 1`).
3. `run-started` abwarten — ab hier läuft das Programm. Kommt es nicht (kein Python im Projekt, keine Startdatei), kommt gleich `run-finished` mit `notstarted` und `error`.
4. `console` mitlesen, `kind: 'stderr'` zeigt einen Fehler, `hint` ist der Erklär-Tipp des Editors.
5. `run-finished` abwarten: `ok` ist ein sauber beendetes Programm, `error` bringt den Traceback, `stopped` heißt abgebrochen (durch `stop` oder die Person im Editor).
6. Bei Bedarf `get-files` — das Programm kann Dateien geschrieben haben.

Ein Programm, das auf `input()` wartet, wartet auf die Person im Editor (das Eingabefeld steht in der Konsole des iframes); die Seite kann die Zeile nicht schicken.
Nach `run` beginnt die Konsole nicht von vorn: sie sammelt weiter, damit nichts verloren geht. Für eine leere Konsole je Aufgabe den ersten `console`-Eintrag nach `run-started` als Beginn lesen.

## Nicht enthalten (Stand jetzt)

Antworten auf `input()` von außen, die Welt als Bild, Aufgabenvorlagen aus der Seite (außer per `load`). Sie lassen sich in
`src/embed/` ergänzen; Protokoll und Prüfung liegen in `protocol.ts`.


## Schreibgeschützte Vorschau

Ein `load` darf `readOnly: true` setzen: Bearbeiten und jeder Weg, der Dateien ändert, sind dann gesperrt,
während Ausführen und Export weiter funktionieren. Ein späteres `load` mit `readOnly: false` hebt das wieder
auf. Für die gespeicherte Rückschau lädt das Backend denselben Editor mit `?embed=1`; laden dürfen nur die in
`config.json` freigegebenen Eltern-Origins, und Backend-Zugangsdaten gehören nicht in die Nachricht.
