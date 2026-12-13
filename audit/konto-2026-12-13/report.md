# Audit: Konto-Menü in der Kopfleiste und Relay-Cursor (Änderungen vom 13.12.2026)

Stand: 13. Dezember 2026, Arbeitsbaum gegen `b5ccfe8` (45 geänderte + 10 neue Dateien; davon die Seitenleisten-/Dateibaum-/Bausteine-Arbeit
vom 12.12., die bereits im [Umsetzungsaudit](../umsetzung-2026-12-12/report.md) geprüft wurde, plus die neuen Änderungen vom 13.12.).
Geprüft wurden zeilenweise die Diffs der neuen Teile (`App.tsx`, `BackendPanel.tsx`, `statusLabels.ts`, `collab.ts`, i18n de/en,
`style.css`, `test/welcome.py`, `test/backend.py`, `PLAN.md`), dazu quer über alle geänderten Dateien nach typischen Fehlerklassen
(rohes HTML, `target="_blank"` ohne `rel`, ungeschützter Storage-Zugriff, Debugging-Reste, doppelte Helfer, tote Links in `PLAN.md` und diesem Bericht).

**Gesamteindruck:** Ein P2-Befund (siehe unten), während des Audits gefunden und sofort behoben. Keine P3. i18n-Parität de/en greift
(existierender Paritätstest). Die Statustexte der Serververbindung liegen jetzt einmal in `statusLabels.ts` (vorher doppelt im Panel).

## Geprüft und ohne Befund

- **Konto-Menü (`App.tsx` `renderHeader`):** Menü ganz rechts vor den Einstellungen (`align="right"`, `title` als Tooltip, Icon `aria-hidden`,
  Text im `btn-text`-Span). Einträge: Überschrift (Server-Projekttitel bzw. `account.local`), nicht wählbarer Status (Server-Sync-Status
  bzw. Autosave-Hinweis), „Jetzt speichern“ (deaktiviert bei schreibgeschütztem Projekt), „ZIP herunterladen“, dann die Backend-Einträge
  („Abmelden“ aus dem Panel bzw. „Projekt mit Code öffnen“). Das Menü erscheint nur bei geöffnetem Projekt (`name &&`) — im Embed bleibt die
  Kopfleiste ohne Projekt-Chrome (`test/embed.py` prüft das und lief grün).
- **„Jetzt speichern“ (`saveNow`):** `flush()` + `connection.sync()`, danach Quittung am Knopf („✓ Gespeichert“ / „⚠ Speichern fehlgeschlagen“,
  2,5 s). Doppelklick während des Speicherns ist über den `saving`-Guard abgefangen. Bei Serververbindung zählt Status ≠ `saved` als fehlgeschlagen
  (z. B. offline — der Entwurf bleibt lokal, wie im Panel-Label ehrlich benannt).
- **Sign-out im Menü (`BackendPanel.tsx`):** `renderHeader` bekommt jetzt Menü-Items statt einer Knopf-Node; die Abmelde-Logik (flush, sync,
  Rückfrage bei ungespeicherten Änderungen, `logout`, `onLogout`) ist unverändert. Panel und Menü zeigen dieselben Statustexte (`statusLabels`).
- **Relay (`collab.ts`):** `setFocus` bricht bei `readOnly` ab — ein Nur-Lese-Teilnehmer sendet keinen Cursor mehr. Konsolenzeilen waren schon
  ausgeschlossen (`shareLines`/`shareRunStart`/`onApp`). Unit-Test „does not broadcast the cursor of a watcher“.
- **CSS:** Die Regeln für die entfernten `.backup-button`/`.sign-out-button` sind entfernt; `.account-menu .menu-button` trägt Button-Optik,
  bei ≤ 560 px wird nur der Text ausgeblendet (Icon bleibt). `test/preferences.py` (Einstellungen als letztes Topbar-Element) bleibt gültig.
- **i18n:** sechs neue Schlüssel `account.*` in de und en identisch; Paritätstest bestanden.
- **Tests:** `test/welcome.py` prüft das Menü (sichtbar, Ablageort, Autosave-Hinweis, Speichern-Quittung am Knopf, ZIP-Download, mobil nur Icon);
  `test/backend.py` meldet über das Menü ab bzw. prüft standalone, dass kein Abmelden-Eintrag existiert. Selektoren greifen gezielt auf
  `.topbar .account-menu .menu-button` — keine Kollision mit Projektmenü oder Einstellungen.
- **QuerChecks:** kein `dangerouslySetInnerHTML`, kein `target="_blank"` ohne `rel`, keine `console.log`/`debugger`-Reste in geänderten Dateien;
  die `sessionStorage`-Zugriffe im Backend-Panel sind unverändert und abgesichert; keine toten Links in `PLAN.md` und diesem Bericht (Linkcheck über
  beide Dateien: keine Befunde).

## P2 — Sync-Status-Abo remountet den Editor (während des Audits gefunden, behoben)

**Befund:** Das Abo auf Statusänderungen der Serververbindung (`backendConnection.subscribe(...)`) erhöhte `revision` — und `revision` ist Teil des
`key` von `ProjectView`. Jeder Sync-Wechsel (z. B. `saving` → `saved` beim Autosave) hätte den gesamten Editor inkl. Cursor und Undo-Verlauf neu
gemountet.

**Behebung:** Eigenes `connTick`-State für das Re-Render der Kopfleiste; `revision` bleibt dem Projekt-Wechsel vorbehalten
([App.tsx](../../src/ui/App.tsx)). Verifiziert: Unit-Tests und alle Browsersuiten laufen mit der Korrektur grün.

## Verifikation

Siehe [verifikation.md](verifikation.md): `tsc --noEmit`, 905 Unit-Tests (94 Dateien), `vite build`, Größenbudget, Browsertests
`welcome.py`, `preferences.py`, `embed.py`, `smoke.py`, `images.py`, `backend.py` (mit Backend-venv) — alle bestanden.

## Währenddessen behoben (Backlog-Punkte 3 vom 13.12.)

- **Konsole fasst gleiche Zeilen zusammen** (P3, Backlog 4.12.): Protokollentscheidung „Zähler am Eintrag“ — der Runner zählt
  Wiederholungen auf der bestehenden Zeile (`ConsoleLine.count`, Konsole zeigt „× n“), fürs Embed trägt der Eintrag optional
  `repeat` (beim Senden gezählt, bereits gesendete Zeilen nicht erneut). Tests: `runner.test.ts`, `run.test.ts`.
- **Fehlerkarte ohne `/project/`-Frame** (P3, Backlog 4.12.): `markNote` zeigt die Karte oben im angezeigten Editorfenster ohne
  Zeilenmarkierung; die Konsole behält den Traceback. Bestehende Suiten `test/help.py`/`test/layout.py` grün.

## Offene Punkte

- Praxistest mit Lernenden zu den drei Aufgaben aus `../umsetzung-2026-12-12/report.md` steht weiterhin aus.
- Die `audit/*/`-Ordner lagen unversioniert im Baum und werden mit diesem Branch eingecheckt.
