"""Browser test of the embed API (milestone 5): an iframe on another origin loads, edits and fetches a project via postMessage.

Needs network (Pyodide, miniworlds), `npm run build` first and Python with Playwright.
Usage:  python test/embed.py [chromium|firefox]
"""
import json, os, shutil, sys
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(__file__))
from support import Server, check, copy_dist, eventually, failures

BROWSER = sys.argv[1] if len(sys.argv) > 1 else "chromium"
EDITOR = "http://localhost:4181"
PARENT = "http://127.0.0.1:4181/parent.html"  # another origin than the editor (localhost), served by the same test server
PAGE = f"""<!doctype html><body><iframe id="f" src="{EDITOR}/?embed=1" width="1100" height="750"></iframe>
<script>
window.msgs = []
addEventListener('message', e => msgs.push({{ origin: e.origin, data: e.data }}))
window.send = m => document.getElementById('f').contentWindow.postMessage({{ app: 'miniworlds-editor', ...m }}, '{EDITOR}')
</script></body>"""

dist = copy_dist()
open(os.path.join(dist, "parent.html"), "w").write(PAGE)
open(os.path.join(dist, "parent-submit.html"), "w").write(PAGE.replace("?embed=1", "?embed=1&submit=1"))

open(os.path.join(dist, "parent-player.html"), "w").write(PAGE.replace("?embed=1", "?embed=1&player=1"))


with open(os.path.join(dist, "config.json")) as config_file:
    editor_config = json.load(config_file)


def allow(origins):
    cfg = {key: value for key, value in editor_config.items() if key != "embedOrigins"}
    if origins is not None:
        cfg["embedOrigins"] = origins
    with open(os.path.join(dist, "config.json"), "w") as config_file:
        json.dump(cfg, config_file)


allow(["http://127.0.0.1:4181"])  # embedding is opt-in: the parent page of this test is listed
server = Server(dist, 4181).start()


def messages(page, type_=None):
    out = [m["data"] for m in page.evaluate("msgs")]
    return [m for m in out if type_ is None or m.get("type") == type_]


def open_parent(browser):
    page = browser.new_page()
    page.goto(PARENT)
    return page


with sync_playwright() as p:
    browser = getattr(p, BROWSER).launch()
    page = open_parent(browser)
    frame = page.frame_locator("#f")
    check("editor announces itself", eventually(lambda: messages(page, "ready"), 30000))

    page.evaluate("""send({ type: 'load', id: 'l1', lang: 'en', files: {
        'main.py': 'print("aus moodle")\\n', 'classes/Hallo.py': 'class Hallo:\\n    pass\\n', 'images/p.png': { base64: 'iVBORw0KGgo=' } } })""")
    check("load is acknowledged with its id", eventually(lambda: any(m.get("id") == "l1" for m in messages(page, "loaded")), 20000))
    check("files are shown", eventually(lambda: frame.locator(".tree .row-main", has_text="main.py").count() > 0 and frame.locator(".tree", has_text="Hallo.py").count() > 0, 20000))
    check("project name chrome is hidden (no project menu)", frame.locator(".topbar", has_text="Project").count() == 0 and frame.locator(".topbar", has_text="Projekt").count() == 0)
    check("language from the page", "English" in frame.locator(".topbar").inner_text())
    check("no experiment hint card in an embedded editor", frame.locator(".world-panel").count() > 0 and frame.locator(".experiment-hint").count() == 0)

    frame.locator(".tree .row-main", has_text="main.py").click()
    check("editor shows the loaded code", eventually(lambda: "aus moodle" in frame.locator(".cm-content").inner_text(), 10000))
    frame.locator(".cm-content").click()
    page.keyboard.press("Control+End")
    page.keyboard.insert_text("# bearbeitet")
    check("change names the edited file (a hint, no content)", eventually(lambda: any(m["paths"] == ["main.py"] and "files" not in m for m in messages(page, "change")), 15000))

    page.evaluate("send({ type: 'get-files', id: 'g1' })")
    check("get-files answers with all files", eventually(lambda: any(m.get("id") == "g1" and "# bearbeitet" in m["files"]["main.py"] and m["files"]["images/p.png"] == {"base64": "iVBORw0KGgo="} for m in messages(page, "files")), 15000))

    page.evaluate("send({ type: 'load', id: 'bad', files: { '../evil.py': 'x' } })")
    check("unsafe path is refused", eventually(lambda: any(m.get("id") == "bad" for m in messages(page, "error")), 10000))
    page.evaluate("send({ type: 'load', id: 'l2', files: { 'main.py': 'print(2)\\n' } })")
    check("a second load replaces the project", eventually(lambda: any(m.get("id") == "l2" for m in messages(page, "loaded")), 10000) and eventually(lambda: frame.locator(".tree", has_text="Hallo.py").count() == 0, 10000))

    origins = {m["origin"] for m in page.evaluate("msgs")}
    check("answers come from the editor's origin only", origins == {EDITOR}, str(origins))

    # the visitor's own project storage must not be reachable through the embed
    opfs = frame.locator("body").evaluate("navigator.storage.getDirectory().then(d => d.getDirectoryHandle('projects')).then(() => 'exists', () => 'none')")
    check("embedded project is not stored in the visitor's projects", opfs == "none", opfs)

    # run inside the embed
    check("world boots in the embed", eventually(lambda: "Ready" in frame.locator(".world-status").inner_text(), 150000))
    frame.locator(".toolbar .run").click()
    check("program runs in the embed", eventually(lambda: "2" in frame.locator(".console-lines").inner_text(), 150000))

    # the page drives the program itself: run, console, result, stop
    page.evaluate("send({ type: 'load', id: 'l4', lang: 'en', files: { 'main.py': 'print(\"hallo welt\")\\n' } })")
    check("project for the page-driven run", eventually(lambda: any(m.get("id") == "l4" for m in messages(page, "loaded")), 10000))
    page.evaluate("send({ type: 'run', id: 'run1' })")
    check("the page can start the program", eventually(lambda: any(m.get("id") == "run1" for m in messages(page, "run-started")), 90000), str(messages(page)))
    check("the console reaches the page", eventually(lambda: any("hallo welt" in line["text"] for m in messages(page, "console") for line in m["lines"]), 30000))
    check("the result says how it ended", eventually(lambda: any(m.get("id") == "run1" and m.get("status") == "ok" and isinstance(m.get("ms"), int) for m in messages(page, "run-finished")), 30000))
    check("console and result carry the editor's kinds", any(line["kind"] == "stdout" for m in messages(page, "console") for line in m["lines"]))

    page.evaluate("send({ type: 'load', id: 'l5', lang: 'en', files: { 'main.py': 'import time\\ntime.sleep(120)\\n' } })")
    check("project for the stop test", eventually(lambda: any(m.get("id") == "l5" for m in messages(page, "loaded")), 10000))
    page.evaluate("send({ type: 'run', id: 'run2' })")
    check("the long program reports that it runs", eventually(lambda: any(m.get("id") == "run2" for m in messages(page, "run-started")), 90000))
    page.evaluate("send({ type: 'stop', id: 'run2' })")
    check("stop ends the run the page started", eventually(lambda: any(m.get("id") == "run2" and m.get("status") == "stopped" for m in messages(page, "run-finished")), 30000))

    page.evaluate("send({ type: 'load', id: 'l6', lang: 'en', files: { 'notes.txt': 'nur text' } })")
    check("project without a program", eventually(lambda: any(m.get("id") == "l6" for m in messages(page, "loaded")), 10000))
    page.evaluate("send({ type: 'run', id: 'run3' })")
    check("a project without a program says so instead of running", eventually(
        lambda: any(m.get("id") == "run3" and m.get("status") == "notstarted" and m.get("error") for m in messages(page, "run-finished")), 20000))
    check("no run-started for a program that cannot run", not any(m.get("id") == "run3" for m in messages(page, "run-started")))
    page.close()

    # ---- the "Hand in" button (only with ?submit=1) sends all files to the page
    page = browser.new_page()
    page.goto("http://127.0.0.1:4181/parent-submit.html")
    frame = page.frame_locator("#f")
    check("editor announces itself (submit page)", eventually(lambda: messages(page, "ready"), 30000))
    page.evaluate("send({ type: 'load', id: 's1', lang: 'de', files: { 'main.py': 'print(1)\\n', 'miniworlds.json': '{\"journal\":[],\"tasks\":[\"Aufgabe\"],\"tasksDone\":{\"0\":true}}' } })")
    check("task progress is reported after load", eventually(lambda: any(m.get("tasks") == [{"index": 0, "text": "Aufgabe", "done": True, "hasCheck": False}] for m in messages(page, "task-progress")), 20000), str(messages(page, "task-progress")))
    check("a hand-in button is offered", eventually(lambda: frame.get_by_role("button", name="Abgeben").count() == 1, 20000))
    frame.get_by_role("button", name="Abgeben").click()
    check("hand-in sends the files and task progress to the page", eventually(lambda: any(m["files"].get("main.py") == "print(1)\n" and m.get("tasks") == [{"index": 0, "text": "Aufgabe", "done": True, "hasCheck": False}] for m in messages(page, "submit")), 15000), str(messages(page, "submit")))
    check("the button confirms", eventually(lambda: frame.get_by_role("button", name="Abgegeben").count() == 1, 5000))
    page.close()
    page = open_parent(browser)
    check("no hand-in button without ?submit=1", eventually(lambda: messages(page, "ready"), 30000) and page.frame_locator("#f").get_by_role("button", name="Abgeben").count() == 0 and page.frame_locator("#f").get_by_role("button", name="Hand in").count() == 0)
    page.close()

    page = browser.new_page()
    page.goto("http://127.0.0.1:4181/parent-player.html")
    frame = page.frame_locator("#f")
    check("gallery player announces its own capability", eventually(
        lambda: any("gallery-player" in m.get("capabilities", []) for m in messages(page, "ready")), 30000))
    source = """from miniworlds import World, Circle

world = World(240, 180)
player = Circle.from_center((120, 90), 20)

@player.register
def on_key_down_a(self):
    print("A received")

@world.register
def on_key_down_left(self):
    self.player_used_arrow = True

world.run()
"""
    page.evaluate("""code => send({type: 'load', id: 'player', lang: 'de', readOnly: true, files: {
        'project.toml': '[project]\\nentry = "game.py"\\n',
        'game.py': code, 'main.py': 'raise RuntimeError("wrong entry")'
    }})""", source)
    player = frame.locator(".gallery-play")
    check("gallery automatically draws the configured start file", eventually(
        lambda: player.get_attribute("data-presented", timeout=1000) == "true", 150000))
    check("gallery has a player without editor panels", frame.locator(".cm-editor").count() == 0)
    check("registered keys appear above the canvas", eventually(
        lambda: set(frame.locator(".player-keys kbd").all_text_contents()) == {"A", "←"}, 6000))
    canvas = frame.locator("canvas.world-canvas")
    check("gallery focuses the canvas for keyboard controls", canvas.evaluate("canvas => canvas === document.activeElement"))
    page.keyboard.press("a")
    check("the key reaches the game", eventually(lambda: "A received" in frame.locator(".console-lines").inner_text(), 6000))
    frame.get_by_role("button", name="Stoppen").click()
    check("gallery stops the current run", eventually(lambda: player.get_attribute("data-phase") == "ready", 6000))
    frame.get_by_role("button", name="Neu starten").click()
    check("gallery can restart the game", eventually(
        lambda: player.get_attribute("data-phase") == "running" and player.get_attribute("data-presented") == "true", 6000))
    page.close()

    # ---- opt-in: unlisted, damaged or missing configuration means nobody ----
    for label, origins in (("another origin listed", ["https://moodle.example"]), ("no embedOrigins entry", None), ("embedOrigins is a string", "http://127.0.0.1:4181")):
        allow(origins)
        page = open_parent(browser)
        page.wait_for_timeout(3000)
        page.evaluate("send({ type: 'get-files', id: 'x' })")
        page.wait_for_timeout(1500)
        check(f"unlisted page receives nothing ({label})", messages(page) == [], str(messages(page)))
        page.close()
    allow(["*"])
    page = open_parent(browser)
    check("explicit * lets any page embed", eventually(lambda: messages(page, "ready"), 30000))
    browser.close()

server.stop()
shutil.rmtree(dist, ignore_errors=True)
print("\nall passed" if not failures else f"\nFAILED: {failures}")
sys.exit(1 if failures else 0)
