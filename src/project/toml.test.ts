import { describe, expect, it } from 'vitest'
import { updateToml } from './toml'

describe('updateToml', () => {
  it('changes a value and keeps the comment next to it', () => {
    const text = '[project]\nname = "Alt"  # steht so in der Aufgabe\nentry = "main.py"\n'
    const out = updateToml(text, [{ table: 'project', key: 'name', value: 'Neu' }])
    expect(out).toBe('[project]\nname = "Neu"  # steht so in der Aufgabe\nentry = "main.py"\n')
  })

  it('leaves keys and tables alone that the editor does not know', () => {
    const text = '# unser Projekt\n[project]\nname = "Spiel"\n\n[lehrer]\nnote = "Bitte nicht ändern"  # Kommentar\n'
    const out = updateToml(text, [{ table: 'project', key: 'entry', value: 'start.py' }])
    expect(out).toBe('# unser Projekt\n[project]\nname = "Spiel"\nentry = "start.py"\n\n[lehrer]\nnote = "Bitte nicht ändern"  # Kommentar\n')
  })

  it('adds a missing key to its table and a missing table at the end', () => {
    const text = '[project]\nname = "Spiel"\n'
    const out = updateToml(text, [
      { table: 'project', key: 'entry', value: 'start.py' },
      { table: 'packages', key: 'requires', value: ['six==1.16'] },
    ])
    expect(out).toBe('[project]\nname = "Spiel"\nentry = "start.py"\n\n[packages]\nrequires = ["six==1.16"]\n')
  })

  it('removes a key that no longer applies and drops the line only', () => {
    const text = '[project]\nname = "Spiel"\nminiworlds = "4.4.0.16"  # gepinnt\nentry = "main.py"\n'
    const out = updateToml(text, [{ table: 'project', key: 'miniworlds', value: null }])
    expect(out).toBe('[project]\nname = "Spiel"\nentry = "main.py"\n')
  })

  it('writes to the top of the file when there is no [project] table', () => {
    const text = 'name = "Spiel"  # ohne Tabelle\n'
    expect(updateToml(text, [{ table: null, key: 'entry', value: 'main.py' }])).toBe('name = "Spiel"  # ohne Tabelle\nentry = "main.py"\n')
  })

  it('keeps CRLF files and a file without a trailing newline as they were', () => {
    expect(updateToml('[project]\r\nname = "Alt"\r\n', [{ table: 'project', key: 'name', value: 'Neu' }])).toBe('[project]\r\nname = "Neu"\r\n')
    expect(updateToml('[project]\nname = "Alt"', [{ table: 'project', key: 'name', value: 'Neu' }])).toBe('[project]\nname = "Neu"')
  })
})
