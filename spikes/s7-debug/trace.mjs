// Spike S7: Debugger-Grundlagen in Pyodide — sys.settrace im gepinnten Pyodide (0.29.5).
// Fragen: feuern call/line/return-Events mit Datei/Zeile? Sind f_locals am Breakpoint lesbar?
// Step-over über Frame-Tiefe? Gibt es JSPI (run_sync) zum synchronen Pausieren? (In Node: nein.)
// Aufruf: node spikes/s7-debug/trace.mjs
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const indexURL = join(root, '.cache', 'pyodide', 'v0.29.5') + '/'
const require = createRequire(import.meta.url)
require(join(indexURL, 'pyodide.js')) // UMD: setzt globalThis.loadPyodide
const { loadPyodide } = globalThis

const pyodide = await loadPyodide({ indexURL })
console.log('pyodide', pyodide.version, '| run_sync (JSPI) in Node:', typeof pyodide.ffi?.run_sync)

pyodide.FS.mkdirTree('/home/pyodide/project')
const program = `def greet(name, times=2):
    total = 0
    for i in range(times):
        total += len(name) + i
    return total

result = greet("krabbe", 3)
print("result", result)
`
pyodide.FS.writeFile('/home/pyodide/project/main.py', program)

// Events landen als JSON-Strings in einer JS-Liste; die Python-Seite entscheidet, was gemeldet wird.
const events = []
globalThis.report = (obj) => events.push(JSON.parse(obj))

pyodide.runPython(`
import sys, json
import js

BP = {"main.py": {4}}          # Breakpoint: main.py Zeile 4 (total = 0)
state = {"depth": 0, "bp": False, "after": []}

def depth_of(frame):
    n = 0
    f = frame
    while f is not None:
        n += 1
        f = f.f_back
    return n

def tracer(frame, event, arg):
    fn = frame.f_code.co_filename
    if fn.endswith("main.py"):
        if event == "call":
            state["depth"] += 1
        elif event == "return":
            state["depth"] -= 1
        elif event == "line":
            line = frame.f_lineno
            if not state["bp"] and line in BP["main.py"]:
                state["bp"] = True
                js.report(json.dumps({
                    "kind": "break", "file": fn, "line": line,
                    "locals": {k: repr(v) for k, v in frame.f_locals.items()},
                    "depth": depth_of(frame),
                }))
            elif state["bp"]:
                state["after"].append([line, depth_of(frame)])
                if len(state["after"]) <= 6:
                    js.report(json.dumps({"kind": "line", "line": line, "depth": depth_of(frame)}))
    return tracer

sys.settrace(tracer)
sys.path.insert(0, "/home/pyodide/project")
import main
sys.settrace(None)
js.report(json.dumps({"kind": "done", "after": state["after"]}))
`)
for (const e of events) console.log(JSON.stringify(e))
