# Verifikation zum Audit vom 6.12.2026

Ausgeführt auf Branch `audit/gesamt-2026-12-06` (Basis `a096112`). Node-Aufrufe mit
`env -u LD_LIBRARY_PATH -u LD_PRELOAD` (Eigenheit dieses Rechners, siehe Audit vom 3.12.).

## Vor den Änderungen (Basis)

| Prüfung | Ergebnis |
|---|---|
| `tsc --noEmit` | keine Meldung |
| `npx vitest run --no-file-parallelism` | 838 Tests in 90 Dateien, alle grün |
| `npm run build` | grün |
| `npm run size` | SHELL 563,2 KB gzip, WASM 3670,8 KB gzip |

## Nach den Änderungen

| Prüfung | Ergebnis |
|---|---|
| `tsc --noEmit` | keine Meldung |
| `npx vitest run --no-file-parallelism` | 876 Tests in 90 Dateien, alle grün (+38: Embed-Grund, Markierungsspalte, beide Erklärschichten mit 33 Meldungen) |
| `npm run build` | grün |
| `npm run size` | SHELL 561,5 KB gzip (−1,7 KB durch die gestrichenen Regeln) |
| `python3 -m py_compile src/runtime/*.py test/*.py scripts/*.py` | keine Fehlerausgabe |
| Linkprüfung über `PLAN.md`, `README.md`, `docs/*.md`, `audit/*/*.md` | keine toten relativen Links |

## Browsertests (Chromium, frischer Build, `vite preview --port 4173`)

| Suite | Ergebnis |
|---|---|
| help (23 Prüfungen, davon 4 neu: „= statt ==“, kein Knopf ohne Tippfehler auf der Zeile, Cursor an der Markierung, Rückweg) | grün |
| smoke | grün |
| layout | grün |
| run | grün |
| a11y (hell und dunkel, inklusive Signatur-Tooltip) | grün |
| embed (eigener Server) | grün |

## Reproduktion von Befund 1

Vor der Änderung, über `errorNote()` mit der Meldung von Python 3.13:

```
SyntaxError: invalid syntax. Maybe you meant '==' or ':=' instead of '='?  =>  Syntaxfehler
```

Danach: `„=“ statt „==“?` mit dem Tipp zu `==`.
