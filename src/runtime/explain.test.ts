import { describe, expect, it } from 'vitest'
import { errorNote, explainError, parseFinalError, topicOf, typoFix } from './explain'

const tb = (last: string) => `Traceback (most recent call last):\n  File "/project/classes/Krabbe.py", line 12, in act\n    self.mov(2)\n${last}`

describe('parseFinalError', () => {
  it('takes the last exception line', () => {
    expect(parseFinalError(tb("AttributeError: 'Krabbe' object has no attribute 'mov'. Did you mean: 'move'?"))).toEqual({
      kind: 'AttributeError',
      message: "'Krabbe' object has no attribute 'mov'. Did you mean: 'move'?",
    })
  })
  it('knows a bare exception name and dotted types', () => {
    expect(parseFinalError('ZeroDivisionError')?.kind).toBe('ZeroDivisionError')
    expect(parseFinalError("pygame.error: Unable to open file 'x'")?.kind).toBe('error')
  })
  it('finds nothing in output that is not a traceback', () => {
    expect(parseFinalError('Hallo Welt')).toBeNull()
    expect(parseFinalError('')).toBeNull()
  })
})

describe('explainError (German)', () => {
  const de = (last: string) => explainError(tb(last), 'de')
  it('turns "Did you mean" into advice', () => {
    expect(de("AttributeError: 'Krabbe' object has no attribute 'mov'. Did you mean: 'move'?")).toMatch(/move/)
    expect(de("NameError: name 'welt' is not defined. Did you mean: 'Welt'?")).toMatch(/Welt/)
  })
  it('explains None, missing arguments, self, wrong types', () => {
    expect(de("AttributeError: 'NoneType' object has no attribute 'x'")).toMatch(/nichts|None/)
    expect(de("TypeError: Krabbe.fressen() missing 1 required positional argument: 'menge'")).toMatch(/menge/)
    expect(de("TypeError: Krabbe.act() missing 1 required positional argument: 'self'")).toMatch(/self/)
    expect(de('TypeError: Krabbe.act() takes 1 positional argument but 2 were given')).toMatch(/self/)
    expect(de('TypeError: can only concatenate str (not "int") to str')).toMatch(/str\(/)
    expect(de("TypeError: unsupported operand type(s) for +: 'int' and 'str'")).toMatch(/int.*str/s)
  })
  it('explains errors around numbers, lists and files', () => {
    expect(de('ZeroDivisionError: division by zero')).toMatch(/Null/)
    expect(de('IndexError: list index out of range')).toMatch(/0/)
    expect(de("ValueError: invalid literal for int() with base 10: 'abc'")).toMatch(/abc/)
    expect(de("FileNotFoundError: [Errno 2] No such file or directory: 'images/fisch.png'")).toMatch(/images\/fisch\.png/)
    expect(de("FileNotFoundError: No file 'images/fisch.png' found in working directory '/project'.")).toMatch(/images\/fisch\.png/)
  })
  it('explains imports, including the classes folder and circles', () => {
    expect(de("ModuleNotFoundError: No module named 'classes.Hai'")).toMatch(/classes\/Hai\.py|Datei/)
    expect(de("ModuleNotFoundError: No module named 'requests'")).toMatch(/Paket/)
    expect(de("ImportError: cannot import name 'Wurm' from partially initialized module 'classes.Wurm' (most likely due to a circular import)")).toMatch(/gegenseitig/)
  })
  it('explains syntax and indentation errors', () => {
    expect(explainError('  File "/project/main.py", line 3\n    if x\n        ^\nSyntaxError: expected \':\'', 'de')).toMatch(/Doppelpunkt/)
    expect(explainError("SyntaxError: '(' was never closed", 'de')).toMatch(/\(/)
    expect(explainError('IndentationError: expected an indented block after \'if\' statement on line 4', 'de')).toMatch(/eingerückt/)
    expect(explainError('IndentationError: unexpected indent', 'de')).toMatch(/eingerückt/)
    expect(explainError('SyntaxError: invalid syntax', 'de')).toMatch(/Zeile/)
  })
  it('says nothing when it has no good advice', () => {
    expect(de('RuntimeError: etwas Eigenes')).toBeNull()
    expect(explainError('Hallo', 'de')).toBeNull()
  })
})

describe('explainError (English)', () => {
  it('answers in English', () => {
    expect(explainError(tb("AttributeError: 'Krabbe' object has no attribute 'mov'. Did you mean: 'move'?"), 'en')).toMatch(/Did you mean|move/)
    expect(explainError('ZeroDivisionError: division by zero', 'en')).toMatch(/zero/i)
  })
})

describe('errorNote', () => {
  const trace = 'Traceback (most recent call last):\n  File "/project/main.py", line 3, in <module>\n    print(nme)\nNameError: name \'nme\' is not defined'
  it('gives the error a plain-language title and carries the tip', () => {
    const note = errorNote(trace, 'en')
    expect(note?.title).toBe('Unknown name')
    expect(note?.tip).toBe(explainError(trace, 'en'))
    expect(note?.tip).toBeTruthy()
    expect(errorNote(trace, 'de')?.title).toBe('Name unbekannt')
  })
  it('takes the title from the rule table when the known cases do not match', () => {
    const len = "Traceback (most recent call last):\n  File \"/project/main.py\", line 3, in <module>\nTypeError: object of type 'int' has no len()"
    expect(errorNote(len, 'de')?.title).toBe('len() auf falschem Typ')
    expect(errorNote(len, 'en')?.title).toBe('len() on wrong type')
    expect(errorNote(len, 'de')?.tip).toBeTruthy()
  })
  it('has no tip for an error without advice, but still the raw title', () => {
    const note = errorNote('Traceback (most recent call last):\nMyOwnError: something', 'en')
    expect(note).toEqual({ title: 'MyOwnError: something', tip: null })
  })
  it('is null when no exception can be read', () => {
    expect(errorNote('just some output', 'en')).toBeNull()
  })
})

describe('typoFix', () => {
  it('reads the misspelt attribute and the suggestion', () => {
    const trace = "Traceback (most recent call last):\n  File \"/project/main.py\", line 3, in <module>\nAttributeError: 'Figur' object has no attribute 'mov'. Did you mean: 'move'?"
    expect(typoFix(trace)).toEqual({ wrong: 'mov', right: 'move' })
    expect(errorNote(trace, 'de')?.fix).toEqual({ wrong: 'mov', right: 'move' })
  })

  it('reads a misspelt name', () => {
    expect(typoFix("NameError: name 'welt' is not defined. Did you mean: 'Welt'?")).toEqual({ wrong: 'welt', right: 'Welt' })
  })

  it('offers nothing without a suggestion', () => {
    expect(typoFix("AttributeError: 'Figur' object has no attribute 'xyz'")).toBeNull()
    expect(typoFix("ZeroDivisionError: division by zero")).toBeNull()
  })
})

describe('topicOf', () => {
  it('names the manual section for the common errors', () => {
    expect(topicOf(tb("NameError: name 'x' is not defined"))).toBe('error-name')
    expect(topicOf(tb("UnboundLocalError: cannot access local variable 'x' where it is not associated with a value"))).toBe('error-name')
    expect(topicOf(tb("AttributeError: 'Actor' object has no attribute 'mov'"))).toBe('error-attribute')
    expect(topicOf(tb('IndentationError: expected an indented block'))).toBe('error-indent')
    expect(topicOf(tb("SyntaxError: expected ':'"))).toBe('error-syntax')
    expect(topicOf(tb("ModuleNotFoundError: No module named 'miniworld'"))).toBe('error-import')
    expect(topicOf(tb('IndexError: list index out of range'))).toBe('error-index')
    expect(topicOf(tb("KeyError: 'rot'"))).toBe('error-key')
    expect(topicOf(tb('ZeroDivisionError: division by zero'))).toBe('error-zero')
    expect(topicOf(tb('RecursionError: maximum recursion depth exceeded'))).toBe('error-recursion')
    expect(topicOf(tb("FileNotFoundError: [Errno 2] No such file or directory: 'images/x.png'"))).toBe('error-file')
    expect(topicOf(tb("pygame.error: No file 'images/x.png' found in working directory '/project'."))).toBe('error-file')
    expect(topicOf(tb('EOFError: EOF when reading a line'))).toBe('error-input')
    expect(topicOf(tb("ValueError: invalid literal for int() with base 10: 'drei'"))).toBe('error-value')
    expect(topicOf(tb('AssertionError'))).toBe('error-assert')
    expect(topicOf(tb('OverflowError: int too large to convert to float'))).toBe('error-number')
  })
  it('separates a method called on the class from other type errors', () => {
    expect(topicOf(tb("TypeError: Actor.__init__() missing 1 required positional argument: 'self'"))).toBe('error-self')
    expect(topicOf(tb("TypeError: can only concatenate str (not \"int\") to str"))).toBe('error-type')
  })
  it('says nothing for an error the manual does not cover', () => {
    expect(topicOf(tb('RuntimeError: etwas Eigenes'))).toBeNull()
    expect(topicOf(tb('pygame.error: video system not initialized'))).toBeNull()
    expect(topicOf('nur Text')).toBeNull()
  })
})

describe('both layers together', () => {
  // the messages pupils meet most: each must get a title and a tip in both languages, whichever layer answers
  const common = [
    "NameError: name 'figur' is not defined",
    "NameError: name 'figur' is not defined. Did you mean: 'Figur'?",
    "UnboundLocalError: cannot access local variable 'punkte' where it is not associated with a value",
    "AttributeError: 'NoneType' object has no attribute 'move'",
    "AttributeError: 'Figur' object has no attribute 'moev'. Did you mean: 'move'?",
    "AttributeError: module 'pygame.mixer' has no attribute 'Sond'",
    "SyntaxError: expected ':'",
    "SyntaxError: '(' was never closed",
    'SyntaxError: unterminated string literal (detected at line 2)',
    "SyntaxError: invalid syntax. Maybe you meant '==' or ':=' instead of '='?",
    'SyntaxError: invalid syntax',
    "SyntaxError: cannot assign to function call here. Maybe you meant '==' instead of '='?",
    "IndentationError: expected an indented block after 'if' statement on line 1",
    'IndentationError: unexpected indent',
    'TabError: inconsistent use of tabs and spaces in indentation',
    'TypeError: can only concatenate str (not "int") to str',
    "TypeError: unsupported operand type(s) for +: 'int' and 'str'",
    'TypeError: Figur.act() takes 1 positional argument but 2 were given',
    "TypeError: Figur.__init__() missing 1 required positional argument: 'position'",
    "TypeError: <lambda>() missing 1 required positional argument: 'x'",
    "TypeError: 'int' object is not subscriptable",
    "TypeError: 'int' object is not iterable",
    "TypeError: object of type 'int' has no len()",
    "ValueError: invalid literal for int() with base 10: 'abc'",
    'ValueError: max() arg is an empty sequence',
    'IndexError: list index out of range',
    "KeyError: 'rot'",
    'ZeroDivisionError: division by zero',
    'RecursionError: maximum recursion depth exceeded',
    "ModuleNotFoundError: No module named 'classes.Wurm'",
    "ImportError: cannot import name 'Wurm' from 'classes.Figur' (/project/classes/Figur.py)",
    "FileNotFoundError: [Errno 44] No such file or directory: 'images/x.png'",
    'EOFError: EOF when reading a line',
  ]
  it.each(common)('explains %s', (last) => {
    for (const lang of ['de', 'en'] as const) {
      const note = errorNote(tb(last), lang)
      expect(note?.tip, `${lang}: ${last}`).toBeTruthy()
      expect(note?.title, `${lang}: ${last}`).not.toBe(last)
    }
  })
  it('says "= instead of ==" for the comparison in an if (Python adds \':=\' to its suggestion there)', () => {
    expect(errorNote(tb("SyntaxError: invalid syntax. Maybe you meant '==' or ':=' instead of '='?"), 'de')?.title).toBe(errorNote(tb("SyntaxError: Maybe you meant '==' instead of '='?"), 'de')?.title)
    expect(errorNote(tb("SyntaxError: invalid syntax. Maybe you meant '==' or ':=' instead of '='?"), 'de')?.tip).toContain('==')
  })
  it('explains an assignment to something that is not a name', () => {
    expect(errorNote(tb("SyntaxError: cannot assign to function call here. Maybe you meant '==' instead of '='?"), 'de')?.title).toBe('Ungültige Zuweisung')
  })
})
