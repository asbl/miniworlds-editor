# Verifikation zum Bedienungs-Audit vom 6.12.2026

Ausgeführt auf Branch `audit/gesamt-2026-12-06` (Basis `c0c9f89`, die beiden geprüften Commits `e2480da`, `9b2bdc6`).
Aufrufe mit `env -u LD_LIBRARY_PATH` bzw. `env -u LD_LIBRARY_PATH -u LD_PRELOAD` (Eigenheit dieses Rechners, siehe
Audit vom 3.12.): Ohne das überschreibt die Umgebung die `libstdc++` von Node und Python.

## Vor den Korrekturen (Stand `9b2bdc6`)

| Prüfung | Ergebnis |
|---|---|
| `tsc --noEmit` | keine Meldung |
| `vitest run` | 877 Tests in 90 Dateien, alle grün |
| `vite build` | grün |
| Nachstellen des Python-Dialogs (Playwright) | **fehlgeschlagen**: Element im DOM, `open === false`, nicht sichtbar, kein `getBoundingClientRect` |
| `test/blocks.py` | **fehlgeschlagen** in zwei Prüfungen (`to_be_focused`, Ist-Wert `inactive`) |

## Nach den Korrekturen

| Prüfung | Ergebnis |
|---|---|
| `tsc --noEmit` | keine Meldung |
| `vitest run --no-file-parallelism` | 882 Tests in 91 Dateien, alle grün (+5: `src/runtime/input.test.ts`) |
| `vite build` | grün |
| `scripts/size.mjs` | SHELL 561,9 KB gzip (Budget 2 MB), BACKGROUND 3670,8 KB gzip (Budget 5 MB) |
| `python3 -m py_compile src/runtime/*.py test/*.py scripts/*.py` | keine Fehlerausgabe |
| Linkprüfung über `PLAN.md`, `README.md`, `docs/*.md`, `audit/*/*.md` | keine toten relativen Links |
| Nachstellen des Python-Dialogs (Playwright) | **grün**: `open === true`, sichtbar, 440 × 171 px |

Ohne `--no-file-parallelism` schlug einmal `src/collab/collab.test.ts` („short codes … expire, and a try is limited per
address“) fehl. Allein gefahren: 34 von 34 grün. Die Prüfung hängt an echten Zeitfenstern und kippt unter der Last von
90 gleichzeitigen Workern; deshalb die Reihenfolge-Führung, wie schon im Audit vom 6.12.

## Browsertests (Chromium, frischer Build, `vite preview --port 4173`)

| Suite | Ergebnis |
|---|---|
| smoke (37 Prüfungen, davon 4 neu zum Python-Dialog) | grün |
| a11y (29, hell und dunkel, schmal, Dialoge, Menüs) | grün |
| layout (30, inkl. der 340 px der mittleren Fenstergröße) | grün |
| history (29, inkl. `pointercancel`-naher Verlauf und Dialog-Fokus) | grün |
| blocks (13) | grün |
| responsive (22) | grün |
| welcome (29) | grün |
| preferences | grün |
| share (29) | grün |
| input (19) | grün |
| world (23) | grün |
| run | grün |
| embed (eigener Server, 9 Einbettungsseiten) | grün — **rot vor der Korrektur**, siehe unten |

Nicht gefahren: `pwa.py`, `selfhost.py`, `collab.py`, `git.py`, `backend.py`, `assist.py`, `student.py`, `live.py` —
sie brauchen einen eigenen Server, Netz oder ein Klassen-Backend.

`embed.py` stand zuerst auf dieser Liste und **hätte nicht darauf stehen dürfen**: Die einbettende Seite benutzt
dieselbe Projektansicht wie der Editor. Sie war denn auch die einzige Suite, die in der CI rot war (sechs Prüfungen,
`FAILED: embed`); nach der Korrektur läuft sie lokal und in der CI durch.

## Reproduktion der drei Befunde

**P1** — Menüpunkt „Python …“, danach am `<dialog>` gemessen:

```
vorher:  dialog in DOM: 1   open: false   sichtbar: false   box: None
nachher: dialog in DOM: 1   open: true    sichtbar: true    box: 440 × 171 px
```

**P2** — `test/blocks.py`, Bausteindialog mit „OK“ geschlossen:

```
AssertionError: Locator expected to be focused
Actual value: inactive
Expect "to_be_focused" locator(".cm-content")
```

**P3** — `src/runtime/input.test.ts` gegen die alte Fassung (`pointercancel` an `onUp`):

```
× releases the button that was pressed, not the left one
× sends nothing twice when a released button is cancelled afterwards
  expected [ 'mousedown', 'mouseup', 'mouseup' ] to deeply equal [ 'mousedown', 'mouseup' ]
```

Mit der Korrektur: 5 von 5 grün.

**P2 (Embed)** — `test/embed.py` auf `e2480da` in einem eigenen Arbeitsverzeichnis, gegen `c0c9f89` (main) und nach der
Korrektur:

```
e2480da  FAIL the page can start the program  … {'type': 'error', 'id': 'run1', 'message': 'run: the editor is not ready'}
c0c9f89  all passed
danach   all passed
```
