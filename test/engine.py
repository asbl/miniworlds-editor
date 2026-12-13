"""Browser test of the engine helpers: execution trace and live numbers (later also API browser, events, costumes, toolbar).

Needs network (Pyodide CDN), `npm run build`, Python with Playwright.
Set MINIWORLDS_TEST_WHEEL to exercise a local miniworlds wheel in place of PyPI.
Usage:  python test/engine.py [chromium|firefox]
"""
import atexit, json, os, re, shutil, sys
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(__file__))
from support import FILES_FIRST, ROOT, Server, check, console, copy_dist, eventually, failures, set_main, wait_ready

BROWSER = sys.argv[1] if len(sys.argv) > 1 else "chromium"
PORT = 4192
dist = Path(ROOT) / "dist"
wheel_path = os.environ.get("MINIWORLDS_TEST_WHEEL")
wheel_version = None
if wheel_path:
    wheel = Path(wheel_path)
    wheel_version = wheel.name.split("-")[1]
    dist = Path(copy_dist())
    atexit.register(shutil.rmtree, dist)
    shutil.copy2(wheel, dist / wheel.name)
    config = dist / "config.json"
    config.write_text(json.dumps({**json.loads(config.read_text()), "miniworldsIndex": "/engine-index.json"}))
    (dist / "engine-index.json").write_text(json.dumps({
        "info": {"version": wheel_version},
        "releases": {wheel_version: [{"url": wheel.name, "filename": wheel.name}]},
    }))
server = Server(dist, PORT).start()
URL = f"http://localhost:{PORT}/"

WORLD = '''import miniworlds as mw


class Figur(mw.Circle):
    def __init__(self, position=(0, 0)):
        super().__init__(position, 15)

    def act(self):
        self.move(2)

    def on_key_down_a(self):
        print("a gedrückt", 5)


welt = mw.World(400, 300)
Figur((200, 150))
welt.run()
'''


TOOLS = '''import miniworlds as mw


class Spiel(mw.World):
    def on_setup(self):
        self.add_background((226, 238, 214))


class Figur(mw.Circle):
    def __init__(self, position=(0, 0)):
        super().__init__(position, 15)

    def act(self):
        pass


welt = Spiel(400, 300)
Figur((200, 150))
welt.run()
'''


def info(page):
    return page.inner_text(".mw-info")


def frame(page):
    m = re.search(r"Schritt (\d+)", info(page))
    return int(m.group(1)) if m else -1


with sync_playwright() as p:
    browser = getattr(p, BROWSER).launch()
    page = browser.new_context(locale="de-DE", viewport={"width": 1400, "height": 860}).new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script(FILES_FIRST)
    page.goto(URL)
    page.wait_for_selector(".cm-content")
    check("python boots", wait_ready(page))
    page.get_by_role("button", name="Experimentieren", exact=True).click()
    set_main(page, WORLD)
    page.wait_for_timeout(1500)
    page.click(".toolbar .run")
    check("world is ready", eventually(lambda: "Schritt 0" in info(page), 90000), info(page))

    # --- 1. execution trace
    page.locator(".mw-controls .primary-ish").click()  # Run: the world was paused
    check("world runs", eventually(lambda: frame(page) > 5, 20000), info(page))
    page.locator(".world-tabs").get_by_role("tab", name="Ausführung").click()
    check("the trace panel exists", page.locator(".trace").count() == 1)
    check("act shows up in the trace", eventually(lambda: "Figur.act" in page.inner_text(".trace"), 10000), page.inner_text(".trace"))
    canvas = page.locator(".world-canvas, canvas").first
    box = canvas.bounding_box()
    page.mouse.click(box["x"] + 20, box["y"] + 20)  # focus the world (empty spot)
    page.keyboard.press("q")
    check("a key nobody listens to is reported", eventually(lambda: page.locator(".trace-ignored").count() >= 1, 10000), page.inner_text(".trace"))
    keyline = page.locator(".trace-ignored", has_text="„q“")
    check("the report names the key once, and what exists", keyline.count() == 1 and "on_key_down_a" in keyline.first.inner_text(), page.inner_text(".trace"))
    page.keyboard.press("a")
    check("a handled key appears as a method", eventually(lambda: "Figur.on_key_down_a" in page.inner_text(".trace"), 10000), page.inner_text(".trace"))
    check("the handler really ran", "a gedrückt" in console(page))

    # --- 2. live numbers
    before = frame(page)
    page.locator(".cm-content").click()
    # put the cursor into the 5 of print("a gedrückt", 5)
    page.keyboard.press("Control+Home")
    for _ in range(11):
        page.keyboard.press("ArrowDown")
    line = page.locator(".cm-activeLine").inner_text()
    check("cursor is on the print line", "a gedrückt" in line, line)
    page.keyboard.press("End")
    page.keyboard.press("ArrowLeft")  # before ")"
    page.keyboard.press("ArrowLeft")  # inside "5"... between "5" and ")"
    page.keyboard.press("Control+Shift+ArrowUp")
    page.keyboard.press("Control+Shift+ArrowUp")
    check("the number changed in the code", "print(\"a gedrückt\", 7)" in page.locator(".cm-activeLine").inner_text(), page.locator(".cm-activeLine").inner_text())
    page.wait_for_timeout(2500)  # past the auto-reload delay
    check("the world was not restarted", console(page).count("Programm gestartet") == 1, console(page)[-200:])
    check("the world kept running", frame(page) > before, f"{before} -> {frame(page)}")
    box = canvas.bounding_box()  # output opened the drawer and resized the preview
    page.mouse.click(box["x"] + 20, box["y"] + 20)
    page.keyboard.press("a")
    check("the new number is live", eventually(lambda: "a gedrückt 7" in console(page), 10000), console(page)[-300:])

    # a start value needs a restart: the world starts again by itself
    page.locator(".cm-content").click()
    page.keyboard.press("Control+Home")
    for _ in range(14):
        page.keyboard.press("ArrowDown")
    page.keyboard.press("End")
    for _ in range(3):
        page.keyboard.press("ArrowLeft")
    page.keyboard.press("Control+Shift+ArrowUp")
    check("a start value restarts the world", eventually(lambda: console(page).count("Programm gestartet") == 2, 30000), console(page)[-300:])

    # slider on a number: rest the mouse on it
    page.wait_for_timeout(500)
    where = page.evaluate("""() => {
      const line = [...document.querySelectorAll('.cm-line')].find((l) => l.textContent.includes('welt = mw.World'))
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const i = n.textContent.indexOf('301')
        if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 3); const b = r.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 } }
      }
      return null
    }""")
    check("found a number to point at", where is not None)
    page.mouse.move(where["x"] - 30, where["y"] - 5)
    page.mouse.move(where["x"], where["y"])
    check("a slider appears on a number", eventually(lambda: page.locator(".cm-num-tip").count() == 1, 5000))
    page.locator(".cm-num-tip input[type=range]").fill("310")
    check("the slider writes the number", eventually(lambda: "World(400, 310)" in page.locator(".cm-content").inner_text(), 5000), page.locator(".cm-content").inner_text()[-200:])
    # a colour that is written as a tuple gets a picker
    page.locator(".cm-content").click()
    page.keyboard.press("Control+End")
    page.keyboard.insert_text("\nwelt.add_background((20, 120, 60))")
    check("a colour gets a swatch", eventually(lambda: page.locator(".cm-swatch").count() == 1, 5000))
    page.locator(".cm-swatch").evaluate("el => { el.value = '#ff0000'; el.dispatchEvent(new Event('input', {bubbles: true})) }")
    check("the picker writes the three numbers", eventually(lambda: "add_background((255, 0, 0))" in page.locator(".cm-content").inner_text(), 5000), page.locator(".cm-content").inner_text()[-120:])

    # ------------------------------------------------------------------ the class tools (reference, events, costumes, panel)
    page.get_by_role("checkbox", name="Bei Änderungen neu starten").uncheck()
    page.get_by_role("button", name="Stopp").click() if page.get_by_role("button", name="Stopp").count() else None
    set_main(page, TOOLS)
    page.wait_for_timeout(1200)
    page.get_by_role("tab", name="Klassen").click()
    check("the diagram shows the classes", eventually(lambda: page.locator(".uml-box .uml-name", has_text="Figur").count() >= 1 and page.locator(".uml-box .uml-name", has_text="Spiel").count() >= 1, 90000), page.locator(".uml-panel").inner_text()[:300])

    def menu(cls, item):
        page.locator(".uml-box", has=page.locator(".uml-name", has_text=cls)).first.locator(".uml-actions").click()
        page.locator(".context-menu button", has_text=item).click()

    # --- 4. the event assistant
    page.locator(".uml-box", has=page.locator(".uml-name", has_text="Figur")).locator(".uml-head").click()
    page.get_by_role("group", name="Figur", exact=True).get_by_role("button", name="Ereignis hinzufügen").click()
    page.get_by_label("Beim Drücken einer Taste (einmal)").check()
    page.locator("dialog[open]").get_by_role("button", name="Weiter", exact=True).click()
    page.locator("dialog select").select_option("left")
    page.get_by_role("button", name="Anlegen").click()
    check("the assistant writes the method for the key", eventually(lambda: "def on_key_down_left(self):" in page.locator(".cm-content").inner_text(), 10000), page.locator(".cm-content").inner_text()[-300:])
    page.wait_for_timeout(600)
    menu("Figur", "Ereignis hinzufügen")
    page.get_by_label("Beim Drücken einer Taste (einmal)").check()
    page.locator("dialog[open]").get_by_role("button", name="Weiter", exact=True).click()
    page.locator("dialog select").select_option("left")
    page.get_by_role("button", name="Anlegen").click()
    check("an existing method is shown, not written twice", eventually(lambda: page.locator("dialog", has_text="gibt es schon").count() == 1, 10000))
    page.get_by_role("button", name="OK").click()
    check("only one such method", page.locator(".cm-content").inner_text().count("def on_key_down_left") == 1)

    # --- 7. costumes and animation
    menu("Figur", "Kostüme bearbeiten")
    check("animation controls stay hidden without frames", page.locator(".costume-options").count() == 0)
    for n in range(2):
        page.get_by_role("button", name="Bild hinzufügen").click()
        page.locator(".imggrid[role=tabpanel] .imgcard").first.click()
        page.wait_for_timeout(500)
        check(f"animation controls depend on frame count {n + 1}", page.locator(".costume-options").count() == (1 if n else 0))
    check("two frames are in the strip", eventually(lambda: page.locator(".costume-frame").count() == 2, 10000))
    page.get_by_role("button", name="Animation übernehmen").click()
    check("the code gets the costume and the animation", eventually(lambda: "self.costume.add_images([" in page.locator(".cm-content").inner_text() and "self.animate_loop(speed=" in page.locator(".cm-content").inner_text(), 10000), page.locator(".cm-content").inner_text()[:600])

    # --- 9. control panel
    menu("Spiel", "Bedienfeld bauen")
    page.get_by_role("button", name="＋ Knopf").click()
    page.get_by_role("button", name="＋ Zähler").click()
    check("the mock lists two widgets", page.locator(".toolbar-item").count() == 2)
    page.get_by_role("button", name="Bedienfeld einfügen").click()
    check("the code builds the panel", eventually(lambda: "mw.Toolbar()" in page.locator(".cm-content").inner_text() and "def on_message(self, message):" in page.locator(".cm-content").inner_text(), 10000), page.locator(".cm-content").inner_text()[:800])

    # all of it runs on the engine
    page.wait_for_timeout(1500)
    page.locator(".toolbar .run").click()
    check("the world with animation and panel starts", eventually(lambda: "Schritt 0" in info(page) or frame(page) > 0, 90000), info(page) + console(page)[-300:])
    check("no traceback", "Traceback" not in console(page), console(page)[-400:])
    screenshot_dir = os.path.join(ROOT, ".cache", "test")
    os.makedirs(screenshot_dir, exist_ok=True)
    page.screenshot(path=os.path.join(screenshot_dir, f"engine-world-{BROWSER}.png"))
    check("the panel made the world wider (the canvas follows the window)", page.evaluate("document.querySelector('canvas').width") > 400, str(page.evaluate("document.querySelector('canvas').width")))

    # --- 3. the reference
    page.locator(".sidebar-tabs .menu-button", has_text="Werkzeuge").click()
    page.get_by_role("menuitem", name="Referenz").click()
    check("the reference lists the engine's methods", eventually(lambda: page.locator(".api-row").count() > 10, 20000))
    page.locator(".api-class select").select_option("Circle")
    class_link = page.get_by_role("link", name="Circle im Handbuch")
    check("the class links to its manual page", class_link.get_attribute("href") == "https://miniworldmaker.de/de/api/actor_shapes.html#miniworlds.actors.shapes.shapes.Circle")
    page.locator(".api-tools input[type=search]").fill("turn_left")
    check("the search narrows the list", eventually(lambda: 1 <= page.locator(".api-row").count() <= 3, 5000), str(page.locator(".api-label").all_inner_texts()))
    page.locator(".cm-line").filter(has_text=re.compile(r"^\s*pass$")).first.click()
    page.locator(".api-row", has_text="turn_left").first.click()
    check("a click opens the description", eventually(lambda: page.locator(".api-detail").count() == 1, 5000))
    check("the description is in German", "Dreht den Actor nach links." in page.locator(".api-detail-doc").inner_text(), page.locator(".api-detail-doc").inner_text())
    method_link = page.get_by_role("link", name="Im Handbuch nachlesen")
    check("the inherited method links to its defining class", method_link.get_attribute("href") == "https://miniworldmaker.de/de/api/actor.html#miniworlds.actors.actor.Actor.turn_left")
    page.locator(".api-add").click()
    check("the add button inserts the call", eventually(lambda: "self.turn_left(" in page.locator(".cm-content").inner_text(), 5000))

    # --- 10. objects-first: the object list and a registered sensor handler
    OBJECTS = '''import miniworlds as mw

def main():
    world = mw.World(400, 300)
    player = mw.Actor((10, 20))
    door = mw.Actor((100, 100))
    temporary = mw.Actor((150, 100))
    if True:
        del temporary

    def spawn():
        coin = mw.Actor((200, 200))

    spawn()
    world.run()
    late = mw.Actor((300, 200))

if __name__ == "__main__":
    main()
'''
    page.get_by_role("tab", name="Dateien").click()
    set_main(page, OBJECTS)
    page.get_by_role("tab", name="Objekte").click()
    check("the object list finds worlds, actors and local objects", eventually(lambda: page.locator(".object-row").count() == 6, 20000), page.locator(".sidebar").inner_text()[:300])
    page.locator(".object-row", has_text="player").get_by_role("button", name="Ereignis hinzufügen …").click()
    page.get_by_label("Berührt ein anderes Objekt (Sensor)").check()
    page.locator("dialog[open]").get_by_role("button", name="Weiter", exact=True).click()
    check("the sensor dialog offers only objects that are in scope", eventually(lambda: page.locator("dialog[open] option").all_inner_texts() == ["door"], 5000), str(page.locator("dialog[open] option").all_inner_texts()))
    page.locator("dialog[open] select").select_option("door")
    page.locator("dialog[open]").get_by_role("button", name="Anlegen", exact=True).click()
    check(
        "the sensor handler stays inside main(), before run()",
        eventually(lambda: re.search(r"^    @player\.register_sensor\(door\)\n    def on_detecting_door\(self, other\):\n        pass\n *\n    world\.run\(\)", page.locator(".cm-content").inner_text(), re.M), 10000),
        page.locator(".cm-content").inner_text()[-300:],
    )
    page.locator(".object-row", has_text="player").get_by_role("button", name="Ereignis hinzufügen …").click()
    page.get_by_label("Berührt ein anderes Objekt (Sensor)").check()
    page.locator("dialog[open]").get_by_role("button", name="Weiter", exact=True).click()
    page.locator("dialog[open] select").select_option("door")
    page.locator("dialog[open]").get_by_role("button", name="Anlegen", exact=True).click()
    check("an existing sensor handler is shown, not written twice", eventually(lambda: page.locator("dialog", has_text="gibt es schon").count() == 1, 10000))
    page.get_by_role("button", name="OK").click()
    check("only one sensor handler", page.locator(".cm-content").inner_text().count("register_sensor(door)") == 1)

    def add_message(receiver, message):
        page.locator(".object-row", has=page.locator(".object-name", has_text=re.compile(f"^{receiver}$"))).get_by_role("button", name="Ereignis hinzufügen …").click()
        page.get_by_label("Nachricht kommt an").check()
        page.locator("dialog[open]").get_by_role("button", name="Weiter", exact=True).click()
        page.get_by_label("Text der Nachricht").fill(message)
        page.locator("dialog[open]").get_by_role("button", name="Anlegen", exact=True).click()

    def editor_code():
        return page.locator(".cm-content").inner_text()

    add_message("player", "Start")
    actor_start = '@player.register_message("Start")\n    def on_message(self, data):\n        pass'
    check("player gets a payload handler", eventually(lambda: actor_start in editor_code(), 5000))
    add_message("world", "Start")
    world_start = '@world.register_message("Start")\n    def receive_start(self, data):\n        pass'
    legacy_start = '@world.register\n    def on_message(self, message):\n        if message == "Start":'
    check("world gets a compatible handler", eventually(lambda: world_start in editor_code() or (not wheel_version and legacy_start in editor_code()), 5000))

    if world_start in editor_code():
        add_message("world", "Stop")
        world_stop = '@world.register_message("Stop")\n    def receive_stop(self, data):'
        check("world can register a second message", eventually(lambda: world_stop in editor_code(), 5000))
        program = editor_code().replace(actor_start, actor_start.removesuffix('pass') + 'print("Actor payload", data)')
        program = program.replace(world_start, world_start.removesuffix('pass') + 'print("World payload", data)')
        program = program.replace('    world.run()', '''    @world.register
    def act(self):
        if not getattr(self, "test_sent", False):
            self.test_sent = True
            self.send_message("Start", 42)

    world.run()''')
        compile(program, "main.py", "exec")
        if page.locator(".toolbar .run.stop").count():
            page.locator(".toolbar .run.stop").click()
        page.locator(".toolbar .run:not(.stop):not(.queued)").wait_for()
        page.get_by_role("tab", name="Dateien").click()
        set_main(page, program)
        page.locator(".toolbar .run").click()
        check("the generated program starts", eventually(lambda: "Schritt 0" in info(page), 30000), console(page)[-300:])
        page.locator(".mw-controls .primary-ish").click()
        check("the generated handlers both receive the payload", eventually(lambda: "Actor payload 42" in console(page) and "World payload 42" in console(page), 10000), console(page)[-300:])

    check("no page errors", not errors, "; ".join(errors))
    browser.close()

server.stop()
print("FAILED: " + ", ".join(failures) if failures else "all engine checks passed")
sys.exit(1 if failures else 0)
