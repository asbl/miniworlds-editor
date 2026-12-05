import type { Lang } from '../i18n'

/**
 * A plain-language explanation for the error at the end of a traceback ("name 'x' is not defined" -> "typo? ..."),
 * for pupils who cannot yet read Python's messages. Rules look at the exception type and message; no explanation is
 * better than a wrong one. Every rule gives a short title (the heading of the error card in the editor) and the
 * longer advice text.
 */
type Text = Record<Lang, string>
interface Rule {
  /** Matched against "Type: message". */
  test: RegExp
  title: (m: RegExpExecArray) => Text
  hint: (m: RegExpExecArray) => Text
}

/** A rule whose title does not depend on the match. */
const R = (test: RegExp, title: Text, hint: (m: RegExpExecArray) => Text): Rule => ({ test, title: () => title, hint })

const q = (s: string | undefined) => `„${s ?? ''}“`
const short = (name: string | undefined) => (name ?? '').replace(/^.*\./, '')
const qe = (s: string | undefined) => `"${s ?? ''}"`

const RULES: Rule[] = [
  // ---- syntax
  R(/^SyntaxError: expected ':'/, { de: 'Doppelpunkt fehlt', en: 'Colon missing' }, () => ({ de: 'Am Ende der Zeile fehlt ein Doppelpunkt „:“ (nach if, else, for, while, def, class).', en: 'A colon ":" is missing at the end of the line (after if, else, for, while, def, class).' })),
  R(/^SyntaxError: '([(\[{])' was never closed/, { de: 'Klammer nicht geschlossen', en: 'Bracket never closed' }, (m) => ({ de: `Die Klammer ${q(m[1])} wurde nie geschlossen. Prüfe auch die Zeilen darunter.`, en: `The bracket ${qe(m[1])} was never closed. Check the lines below as well.` })),
  R(/^SyntaxError: unterminated string literal/, { de: 'Text nicht abgeschlossen', en: 'Unterminated string' }, () => ({ de: 'Ein Text beginnt mit Anführungszeichen, endet aber nicht damit. Setze am Ende der Zeile das passende Anführungszeichen.', en: 'A text starts with a quotation mark but never ends with one. Add the matching quotation mark at the end of the line.' })),
  R(/^SyntaxError: Missing parentheses in call to 'print'/, { de: 'print ohne Klammern', en: 'print without brackets' }, () => ({ de: 'In Python 3 schreibt man print(...) mit Klammern.', en: 'In Python 3, print is written with parentheses: print(...).' })),
  R(/^SyntaxError: invalid syntax\. Maybe you meant '==' or ':=' instead of '='/, { de: '„=“ statt „==“?', en: '“=” instead of “==”?' }, () => ({ de: 'Zum Vergleichen schreibt man zwei Gleichheitszeichen „==“. Ein einzelnes „=“ weist einen Wert zu.', en: 'To compare, write two equal signs "==". A single "=" assigns a value.' })),
  R(/^SyntaxError: invalid syntax\. Perhaps you forgot a comma/, { de: 'Komma fehlt?', en: 'Missing comma?' }, () => ({ de: 'Zwischen zwei Werten in einer Liste oder in Klammern fehlt vermutlich ein Komma.', en: 'A comma is probably missing between two values in a list or in brackets.' })),
  R(/^SyntaxError: cannot assign to (.+) here/, { de: 'Ungültige Zuweisung', en: 'Invalid assignment' }, () => ({ de: 'Links vom „=“ muss ein Name stehen (z. B. x = 5). Zum Vergleichen: „==“.', en: 'A name has to stand left of "=" (for example x = 5). To compare, use "==".' })),
  R(/^SyntaxError: invalid syntax/, { de: 'Syntaxfehler', en: 'Syntax error' }, () => ({ de: 'Python versteht diese Zeile nicht. Prüfe sie und die Zeile davor: fehlt eine Klammer, ein Anführungszeichen, ein Komma oder ein Doppelpunkt?', en: 'Python cannot read this line. Check it and the line before: is a bracket, quotation mark, comma or colon missing?' })),
  R(/^IndentationError: expected an indented block/, { de: 'Einrückung fehlt', en: 'Indentation missing' }, () => ({ de: 'Nach einem Doppelpunkt muss die nächste Zeile eingerückt sein (4 Leerzeichen).', en: 'After a colon the next line has to be indented (4 spaces).' })),
  R(/^IndentationError: unexpected indent/, { de: 'Zu weit eingerückt', en: 'Indented too far' }, () => ({ de: 'Diese Zeile ist eingerückt, ohne dass davor ein Doppelpunkt steht. Rücke sie wie die Zeile darüber ein.', en: 'This line is indented without a colon before it. Indent it like the line above.' })),
  R(/^IndentationError: unindent does not match/, { de: 'Einrückung passt nicht', en: 'Indentation mismatch' }, () => ({ de: 'Die Einrückung passt zu keiner Zeile darüber. Nimm überall gleich viele Leerzeichen pro Ebene.', en: 'The indentation matches no line above. Use the same number of spaces for each level.' })),
  R(/^TabError/, { de: 'Tabs und Leerzeichen gemischt', en: 'Tabs and spaces mixed' }, () => ({ de: 'Tabulator und Leerzeichen sind gemischt. Nimm nur Leerzeichen zum Einrücken.', en: 'Tabs and spaces are mixed. Indent with spaces only.' })),

  // ---- names and attributes
  R(/^NameError: name '([^']+)' is not defined(?:\. Did you mean: '([^']+)'\?)?/, { de: 'Name unbekannt', en: 'Unknown name' }, (m) => ({
      de: m[2] ? `Der Name ${q(m[1])} ist nicht bekannt. Meintest du ${q(m[2])}? Achte auf Groß- und Kleinschreibung.` : `Der Name ${q(m[1])} ist nicht bekannt. Tippfehler? Hast du ihn vorher zugewiesen oder importiert? Groß- und Kleinschreibung zählt.`,
      en: m[2] ? `The name ${qe(m[1])} is not known. Did you mean ${qe(m[2])}? Capital letters matter.` : `The name ${qe(m[1])} is not known. A typo? Did you assign or import it before? Capital letters matter.` })),
  R(/^UnboundLocalError: (?:cannot access local variable|local variable) '([^']+)'/, { de: 'Variable vor dem ersten Wert', en: 'Variable used before assignment' }, (m) => ({ de: `${q(m[1])} bekommt in dieser Funktion einen Wert, wird aber vorher schon gelesen. Gib der Variablen zuerst einen Wert. Soll es ein Attribut des Objekts sein, schreibe self.${m[1]}.`, en: `${qe(m[1])} gets a value in this function but is read before that. Give the variable a value first. For an attribute of the object, write self.${m[1]}.` })),
  R(/^AttributeError: 'NoneType' object has no attribute '([^']+)'/, { de: 'Attribut von None', en: 'Attribute of None' }, (m) => ({ de: `Der Wert ist None (nichts), daher gibt es kein ${q(m[1])}. Oft fehlt bei einer Funktion ein return, oder ein gesuchtes Objekt wurde nicht gefunden.`, en: `The value is None (nothing), so there is no ${qe(m[1])}. Often a function is missing a return, or an object that was looked for was not found.` })),
  R(/^AttributeError: module '([^']+)' has no attribute '([^']+)'/, { de: 'Modul hat das Attribut nicht', en: 'Module has no such attribute' }, (m) => ({ de: `Das Modul ${q(m[1])} enthält kein ${q(m[2])}. Tippfehler? Groß- und Kleinschreibung zählt.`, en: `The module ${qe(m[1])} has no ${qe(m[2])}. A typo? Capital letters matter.` })),
  R(/^AttributeError: '([^']+)' object has no attribute '([^']+)'(?:\. Did you mean: '([^']+)'\?)?/, { de: 'Attribut existiert nicht', en: 'No such attribute' }, (m) => ({
      de: `Objekte vom Typ ${q(m[1])} haben kein Attribut und keine Methode ${q(m[2])}.${m[3] ? ` Meintest du ${q(m[3])}?` : ' Tippfehler? Oder wurde das Attribut in __init__ nie angelegt?'}`,
      en: `Objects of type ${qe(m[1])} have no attribute or method ${qe(m[2])}.${m[3] ? ` Did you mean ${qe(m[3])}?` : ' A typo? Or was the attribute never created in __init__?'}` })),

  // ---- imports
  R(/^ModuleNotFoundError: No module named '([^']+)'/, { de: 'Modul nicht gefunden', en: 'Module not found' }, (m) => ({ de: `Das Modul ${q(m[1])} gibt es hier nicht. Tippfehler? Eigene Klassen importierst du so: from classes.Name import Name. Zusatzpakete installierst du über „Pakete“.`, en: `There is no module ${qe(m[1])} here. A typo? Import your own classes like this: from classes.Name import Name. Install extra packages with "Packages".` })),
  R(/^ImportError: cannot import name '([^']+)' from '([^']+)'/, { de: 'Name nicht im Modul', en: 'Name not in module' }, (m) => ({ de: `In ${q(m[2])} gibt es kein ${q(m[1])}. Prüfe den Namen und ob die Klasse in dieser Datei steht (Groß- und Kleinschreibung).`, en: `There is no ${qe(m[1])} in ${qe(m[2])}. Check the name and whether the class is in that file (capital letters matter).` })),
  R(/^ImportError: attempted relative import/, { de: 'Relativer Import', en: 'Relative import' }, () => ({ de: '„from . import …“ funktioniert nur innerhalb eines Pakets. Für eigene Klassen im Projekt: „from classes.Name import Name“.', en: '"from . import …" only works inside a package. For your own classes in a project use: "from classes.Name import Name".' })),

  // ---- types and values
  R(/^TypeError: can only concatenate str \(not "(\w+)"\) to str/, { de: 'Text und Zahl mit +', en: 'Text and number with +' }, (m) => ({ de: `Text und ${m[1]} lassen sich nicht mit + verbinden. Wandle um: str(zahl) macht aus einer Zahl einen Text.`, en: `Text and ${m[1]} cannot be joined with +. Convert it: str(number) turns a number into text.` })),
  R(/^TypeError: unsupported operand type\(s\) for ([^:]+): '(\w+)' and '(\w+)'/, { de: 'Operator auf falschen Typen', en: 'Operator on wrong types' }, (m) => ({ de: `Mit ${q(m[1])} lassen sich ${m[2]} und ${m[3]} nicht verrechnen. Zahlen und Texte vorher mit int(), float() oder str() umwandeln.`, en: `${qe(m[1])} does not work on ${m[2]} and ${m[3]}. Convert with int(), float() or str() first.` })),
  R(/^TypeError: bad operand type for unary (\S+): '(\w+)'/, { de: 'Operator auf falschem Typ', en: 'Operator on wrong type' }, (m) => ({ de: `„${m[1]}“ funktioniert nicht mit einem Wert vom Typ „${m[2]}“. Wandle den Wert vorher um, z. B. mit int(…).`, en: `"${m[1]}" does not work on a value of type "${m[2]}". Convert the value first, e.g. with int(…).` })),
  R(/^TypeError: '(\w+)' object is not callable/, { de: 'Kein Aufruf möglich', en: 'Not callable' }, (m) => ({ de: `Hinter einem Wert vom Typ ${m[1]} stehen Klammern (), als wäre er eine Funktion. Hast du eine Variable genauso genannt wie eine Funktion?`, en: `Brackets () follow a value of type ${m[1]} as if it were a function. Did you give a variable the same name as a function?` })),
  R(/^TypeError: (\S+)\(\) missing (\d+) required positional arguments?: (.+)/, { de: 'Argumente fehlen', en: 'Missing arguments' }, (m) => ({ de: `Beim Aufruf von ${short(m[1])}() fehlt ${m[2] === '1' ? 'ein Wert' : 'es an Werten'}: ${m[3]}.`, en: `The call of ${short(m[1])}() is missing ${m[2] === '1' ? 'a value' : 'values'}: ${m[3]}.` })),
  R(/^TypeError: (\S+)\(\) takes (\d+) positional arguments? but (\d+) (?:was|were) given/, { de: 'Zu viele Argumente', en: 'Too many arguments' }, (m) => ({ de: `${short(m[1])}() erwartet ${m[2]} Wert(e), du übergibst ${m[3]}. Bei Methoden zählt self mit.`, en: `${short(m[1])}() expects ${m[2]} value(s) but gets ${m[3]}. In methods, self counts.` })),
  R(/^TypeError: '(\w+)' object is not subscriptable/, { de: 'Kein Indexzugriff', en: 'Not subscriptable' }, (m) => ({ de: `Mit eckigen Klammern [ ] greift man auf Listen, Texte und Dictionaries zu, nicht auf Werte vom Typ ${m[1]}.`, en: `Square brackets [ ] work on lists, texts and dictionaries, not on values of type ${m[1]}.` })),
  R(/^TypeError: '(\w+)' object does not support item assignment/, { de: 'Element nicht änderbar', en: 'Item not assignable' }, (m) => ({ de: `Einzelne Teile eines Werts vom Typ ${m[1]} lassen sich nicht ändern. Bei Texten und Tupeln musst du einen neuen Wert bauen.`, en: `Single parts of a ${m[1]} cannot be changed. For texts and tuples build a new value instead.` })),
  R(/^TypeError: '(\w+)' object is not iterable/, { de: 'Nicht iterierbar', en: 'Not iterable' }, (m) => ({ de: `Eine for-Schleife braucht eine Liste, einen Text oder range(...), keinen Wert vom Typ ${m[1]}. Für eine Zahl n: for i in range(n).`, en: `A for loop needs a list, a text or range(...), not a value of type ${m[1]}. For a number n: for i in range(n).` })),
  R(/^TypeError: object of type '(\w+)' has no len\(\)/, { de: 'len() auf falschem Typ', en: 'len() on wrong type' }, (m) => ({ de: `len() zählt nur Einträge von Liste, Text und Wörterbuch – nicht von „${m[1]}“.`, en: `len() only counts entries of a list, text or dictionary, not of "${m[1]}".` })),
  R(/^TypeError: 'in <(.+)>' requires (\w+) as left operand, not (\w+)/, { de: '„in“ mit falschem Typ', en: '“in” with wrong type' }, (m) => ({ de: `Links vom „in“ muss ein ${m[2]} stehen, kein „${m[3]}“ – sonst kann Python nicht in ${q(m[1])} suchen.`, en: `Left of "in" has to be a ${m[2]}, not "${m[3]}" – otherwise Python cannot search in ${qe(m[1])}.` })),
  R(/^TypeError: must be (\w+), not (\w+)/, { de: 'Falscher Typ', en: 'Wrong type' }, (m) => ({ de: `Hier wird ein Wert vom Typ „${m[1]}“ erwartet, nicht „${m[2]}“. Wandle um mit str(…), int(…) oder float(…).`, en: `A value of type "${m[1]}" is expected here, not "${m[2]}". Convert with str(…), int(…) or float(…).` })),
  R(/^TypeError: '[<>]=?' not supported between instances of '(\w+)' and '(\w+)'/, { de: 'Vergleich nicht möglich', en: 'Comparison not supported' }, (m) => ({ de: `${m[1]} und ${m[2]} lassen sich nicht vergleichen. Eingaben sind immer Text: mit int() oder float() umwandeln.`, en: `${m[1]} and ${m[2]} cannot be compared. Input is always text: convert it with int() or float().` })),
  R(/^ValueError: invalid literal for int\(\) with base 10: (.+)/, { de: 'Keine ganze Zahl', en: 'Not a whole number' }, (m) => ({ de: `${m[1]} ist keine ganze Zahl. Bei einer Eingabe: Nur Ziffern eingeben, ohne Leerzeichen und ohne Komma.`, en: `${m[1]} is not a whole number. For input: type digits only, without spaces or a comma.` })),
  R(/^ValueError: could not convert string to float: (.+)/, { de: 'Keine Dezimalzahl', en: 'Not a decimal number' }, (m) => ({ de: `${m[1]} ist keine Dezimalzahl. Python schreibt den Punkt statt des Kommas: 3.5`, en: `${m[1]} is not a decimal number. Use a point: 3.5` })),
  R(/^ValueError: not enough values to unpack \(expected (\d+), got (\d+)\)/, { de: 'Zu wenig Werte', en: 'Not enough values' }, (m) => ({ de: `Links stehen ${m[1]} Namen, aber rechts gibt es nur ${m[2]} Werte.`, en: `${m[1]} names on the left but only ${m[2]} values on the right.` })),
  R(/^ValueError: too many values to unpack \(expected (\d+)/, { de: 'Zu viele Werte', en: 'Too many values' }, (m) => ({ de: `Links stehen nur ${m[1]} Namen, rechts gibt es mehr Werte.`, en: `Only ${m[1]} names on the left but more values on the right.` })),
  R(/^ValueError: (max|min)\(\) arg is an empty sequence/, { de: 'Leere Folge', en: 'Empty sequence' }, (m) => ({ de: `${m[1]}() bekommt eine leere Liste oder einen leeren Text. Prüfe vorher mit „if liste:“, ob etwas eingefügt wurde.`, en: `${m[1]}() gets an empty list or text. Check first with "if list:" whether something was added.` })),
  R(/^ValueError: math domain error/, { de: 'Ungültiger math-Wert', en: 'Invalid math value' }, () => ({ de: 'Diese math-Funktion bekommt einen Wert, den sie nicht verarbeiten kann, z. B. sqrt(-1) oder log(0).', en: 'This math function gets a value it cannot handle, e.g. sqrt(-1) or log(0).' })),
  R(/^OverflowError/, { de: 'Zahl zu groß', en: 'Number too large' }, () => ({ de: 'Die Zahl ist zu groß für Python, z. B. eine riesige Potenz wie 10**10**10. Nimm kleinere Werte.', en: 'The number is too large for Python, e.g. a huge power like 10**10**10. Use smaller values.' })),
  R(/^AssertionError/, { de: 'assert nicht erfüllt', en: 'Assertion failed' }, () => ({ de: 'Die Bedingung in der assert-Zeile war falsch. Prüfe die Werte in dieser Zeile.', en: 'The condition in the assert line was false. Check the values in that line.' })),
  R(/^IndexError: (?:list|tuple|string) index out of range/, { de: 'Index außerhalb der Liste', en: 'Index out of range' }, () => ({ de: 'Es gibt kein Element an dieser Stelle. Das erste Element hat die Nummer 0, das letzte die Nummer len(liste) - 1. Ist die Liste vielleicht leer?', en: 'There is no element at this position. The first element is number 0, the last one len(list) - 1. Is the list empty?' })),
  R(/^KeyError: (.+)/, { de: 'Schlüssel fehlt', en: 'Missing key' }, (m) => ({ de: `Im Dictionary gibt es den Schlüssel ${m[1]} nicht. Tippfehler? Mit „in“ kannst du vorher prüfen.`, en: `The dictionary has no key ${m[1]}. A typo? Check first with "in".` })),
  R(/^ZeroDivisionError/, { de: 'Division durch null', en: 'Division by zero' }, () => ({ de: 'Durch 0 kann man nicht teilen. Prüfe, ob der Teiler 0 werden kann.', en: 'You cannot divide by 0. Check whether the divisor can become 0.' })),
  R(/^RecursionError/, { de: 'Rekursion ohne Ende', en: 'Endless recursion' }, () => ({ de: 'Eine Funktion ruft sich immer wieder selbst auf, ohne anzuhalten. Es fehlt eine Bedingung, die die Wiederholung beendet.', en: 'A function keeps calling itself without stopping. A condition that ends the repetition is missing.' })),
  R(/^FileNotFoundError: [^']*'([^']+)'/, { de: 'Datei nicht gefunden', en: 'File not found' }, (m) => ({ de: `Die Datei ${q(m[1])} gibt es nicht. Der Pfad gilt vom Projektordner aus; Groß- und Kleinschreibung zählt. Bilder gehören in den Ordner images.`, en: `The file ${qe(m[1])} does not exist. The path starts at the project folder; capital letters matter. Images belong in the images folder.` })),
  R(/^UnicodeDecodeError/, { de: 'Datei nicht als Text lesbar', en: 'Not readable as text' }, () => ({ de: 'Die geöffnete Datei ist kein normaler UTF-8-Text, z. B. ein Bild. Schau im Dateibaum, welche Datei der Code lesen wollte.', en: 'The opened file is not a normal UTF-8 text, e.g. an image. Check in the file tree which file the code wanted to read.' })),
  R(/^EOFError/, { de: 'Keine Eingabe mehr', en: 'No more input' }, () => ({ de: 'Das Programm wollte eine Eingabe lesen, bekam aber keine mehr.', en: 'The program wanted to read input but there was none left.' })),
]

/** The error line of a traceback ("ValueError: ..."), or null. */
function errorLine(traceback: string): string | null {
  const lines = traceback.split('\n').map((l) => l.trimEnd())
  for (let i = lines.length - 1; i >= 0; i--) {
    if (/^[A-Za-z_][\w.]*(Error|Exception|Exit|Interrupt|Warning)\b/.test(lines[i] ?? '')) return (lines[i] as string).replace(/^[\w.]+\.(\w+Error)/, '$1')
  }
  return null
}

/** Short card title and plain-language advice for the error at the end of a traceback, or null. */
export interface Explanation {
  title: string
  tip: string
}

export function explainFull(traceback: string, lang: Lang): Explanation | null {
  const line = errorLine(traceback)
  if (!line) return null
  for (const rule of RULES) {
    const match = rule.test.exec(line)
    if (match) return { title: rule.title(match)[lang], tip: rule.hint(match)[lang] }
  }
  return null
}

/** Only the advice text; null when there is no rule for this error. */
export function explainError(traceback: string, lang: Lang): string | null {
  return explainFull(traceback, lang)?.tip ?? null
}
