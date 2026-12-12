"""Browser test of "one class per file": on import and after the fact.

Imports a single-file program, checks that the classes got files of their own and that the program still runs; then
imports a second one without the option and converts it from the project menu.

Needs network (Pyodide from the CDN, miniworlds from PyPI), `npm run build && npx vite preview --port 4173`
and Python with Playwright. Usage:  python test/split.py [chromium|firefox]
"""
import os, sys, tempfile
from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(__file__))
from support import FILES_FIRST, check, console, eventually, failures

URL = "http://localhost:4173/"
BROWSER = sys.argv[1] if len(sys.argv) > 1 else "chromium"

PROGRAM = '''import miniworlds as mw


class Spielfeld(mw.World):
    print("order: Spielfeld")
    def on_setup(self):
        self.add_background((226, 238, 214))


print("order: zwischen den Klassen")


class Figur(mw.Circle):
    print("order: Figur")
    def __init__(self, position=(0, 0)):
        super().__init__(position, 15)
        self.fill_color = (60, 110, 200)

    def act(self):
        self.move(1)


welt = Spielfeld(400, 300)
figur = Figur((200, 150))
print("order:", repr("""oben


unten"""))
print("geteilt gestartet")
welt.run()
'''

MONSTER = '''import miniworlds as mw

FARBE = (20, 24, 40)


class Welt(mw.World):
    def on_setup(self):
        self.add_background(FARBE)


class Monster(mw.Circle):
    def act(self):
        self.move(2)


welt = Welt(400, 300)
monster = Monster((200, 150))
print("monster gestartet")
welt.run()
'''


def dialog_text(page):
    return page.inner_text("dialog[open]") if page.locator("dialog[open]").count() else ""


def close_dialog(page):
    page.locator("dialog[open]").get_by_role("button", name="OK").click()


def write(name, code):
    folder = tempfile.mkdtemp(prefix="mw-split-")
    path = os.path.join(folder, name)
    open(path, "w").write(code)
    return path


def tree(page):
    return page.inner_text(".tree")


def run_output(page):
    return console(page).rpartition("▶ Programm gestartet")[2]


with sync_playwright() as p:
    browser = getattr(p, BROWSER).launch()
    ctx = browser.new_context(locale="de-DE", viewport={"width": 1300, "height": 800})
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script(FILES_FIRST)
    page.goto(URL)
    page.wait_for_selector(".cm-content")

    def guide():
        page.locator(".topbar .menu-button").filter(has_text="Projekt:").click()
        page.get_by_role("menuitem", name="Projekt importieren …", exact=True).click()
        return page.locator("dialog[open] input[type=checkbox]")

    def choose_python(name, program):
        with page.expect_file_chooser() as chooser:
            page.locator("dialog[open]").get_by_role("button", name="Python-Dateien auswählen …").click()
        chooser.value.set_files(write(name, program))

    # Import the original, run it, then import the same source with an explicit split.
    split_box = guide()
    check("the option is off by default", not split_box.is_checked())
    check("the import option is marked experimental", page.get_by_role("checkbox", name="Klassen in eigene Dateien aufteilen (experimentell)").count() == 1)
    choose_python("original.py", PROGRAM)
    check("the original opens as a single-file project", eventually(lambda: "original" in page.inner_text(".topbar") and page.locator(".badge", has_text="Einzeldatei-Projekt").count() == 1, 20000))
    page.click(".toolbar .run")
    check("the original program runs", eventually(lambda: "geteilt gestartet" in run_output(page), 120000))
    original_output = [line for line in run_output(page).splitlines() if line.startswith("order:")]
    check("the original produced all four comparison lines", len(original_output) == 4, str(original_output))
    page.click(".toolbar .stop")

    split_box = guide()
    split_box.check()
    check("opting in is remembered", page.evaluate("JSON.parse(localStorage.getItem('miniworlds-editor.prefs')).splitImport") is True)
    choose_python("spiel.py", PROGRAM)
    check("import previews the split before changing the project", eventually(lambda: "Figur → classes/Figur.py" in dialog_text(page), 20000), dialog_text(page))
    page.locator("dialog[open]").get_by_role("button", name="Umwandeln", exact=True).click()
    check("the import reports two split classes", eventually(lambda: "2 Klassen in eigene Dateien umgewandelt" in dialog_text(page), 20000), dialog_text(page))
    close_dialog(page)
    check("each class has a file of its own", eventually(lambda: "Spielfeld.py" in tree(page) and "Figur.py" in tree(page), 10000), tree(page))
    check("the project is no single-file project any more", page.locator(".badge").filter(has_text="Einzeldatei-Projekt").count() == 0)
    page.locator(".sidebar-tabs").get_by_role("tab", name="Klassen").click()
    check("the class tools are usable now", eventually(lambda: page.locator(".uml-panel button", has_text="Neue Klasse").is_enabled(), 10000))
    previous_runs = console(page).count("▶ Programm gestartet")
    page.click(".toolbar .run")
    check("the split program still runs", eventually(lambda: console(page).count("▶ Programm gestartet") > previous_runs and "geteilt gestartet" in run_output(page), 120000), console(page)[-300:])
    converted_output = [line for line in run_output(page).splitlines() if line.startswith("order:")]
    check("the split keeps Python execution order and multiline values", converted_output == original_output, str(converted_output))
    page.click(".toolbar .stop")

    # Import with splitting enabled, then cancel its preview. The original remains.
    split_box = guide()
    check("the option remains enabled on the next import", split_box.is_checked())
    choose_python("monster.py", MONSTER)
    check("the optional split is previewed", eventually(lambda: "Monster → classes/Monster.py" in dialog_text(page), 20000))
    page.locator("dialog[open]").get_by_role("button", name="Abbrechen").click()
    # this path stays silent on success: the project simply appears
    check("the imported project opens", eventually(lambda: "monster" in page.inner_text(".topbar"), 20000), page.inner_text(".topbar"))
    check("the badge says single-file project", eventually(lambda: page.locator(".badge").filter(has_text="Einzeldatei-Projekt").count() == 1, 10000), tree(page))
    page.locator(".topbar .menu-button").filter(has_text="Projekt:").click()
    page.get_by_role("menuitem", name="In Klassen pro Datei umwandeln (experimentell) …", exact=True).click()
    check("the preview names the class that moves", eventually(lambda: "Monster → classes/Monster.py" in dialog_text(page), 10000), dialog_text(page))
    check("and the one that stays, with its reason", "braucht FARBE" in dialog_text(page), dialog_text(page))
    other = ctx.new_page()
    other.goto(URL + "compatibility.json")
    other.evaluate("""async () => {
        const root = await navigator.storage.getDirectory()
        const projects = await root.getDirectoryHandle('projects')
        const game = await projects.getDirectoryHandle('monster')
        const main = await game.getFileHandle('main.py')
        const text = await (await main.getFile()).text()
        const writer = await main.createWritable()
        await writer.write(text + '\\n# Änderung aus dem anderen Tab\\n')
        await writer.close()
    }""")
    other.close()
    page.locator("dialog[open]").get_by_role("button", name="Umwandeln").click()
    check("a changed project requires a new confirmation", eventually(lambda: "aktualisierte Vorschau" in dialog_text(page), 20000))
    close_dialog(page)
    check("the updated preview is shown", eventually(lambda: "Monster → classes/Monster.py" in dialog_text(page), 10000))
    page.locator("dialog[open]").get_by_role("button", name="Umwandeln").click()
    check("the conversion is reported", eventually(lambda: "Klassen in eigene Dateien umgewandelt" in dialog_text(page), 20000), dialog_text(page))
    close_dialog(page)
    check("the moving class has a file", eventually(lambda: "Monster.py" in tree(page), 10000), tree(page))
    check("the badge is gone", page.locator(".badge").filter(has_text="Einzeldatei-Projekt").count() == 0)
    page.locator(".sidebar-tabs").get_by_role("tab", name="Klassen").click()
    check(
        "the diagram shows both classes",
        eventually(lambda: "Monster" in page.inner_text(".uml-panel") and "Welt" in page.inner_text(".uml-panel"), 150000),
        page.inner_text(".uml-panel")[:200],
    )
    page.click(".toolbar .run")
    check("the program runs after the conversion too", eventually(lambda: "monster gestartet" in console(page), 120000), console(page)[-300:])

    page.click(".toolbar .stop")
    guide()
    choose_python("undo.py", PROGRAM)
    check("the preview is marked experimental", eventually(lambda: "experimentell" in dialog_text(page) and "Figur → classes/Figur.py" in dialog_text(page), 20000))
    page.get_by_role("button", name="Umwandeln", exact=True).click()
    page.get_by_role("button", name="Umwandlung rückgängig machen", exact=True).click()
    check("the direct undo is confirmed", eventually(lambda: "Die Umwandlung wurde rückgängig gemacht." in dialog_text(page), 10000))
    close_dialog(page)
    check("the undone import opens in its original form", eventually(lambda: "Projekt: undo" in page.inner_text(".topbar") and page.locator(".badge", has_text="Einzeldatei-Projekt").count() == 1, 20000))
    check("the generated class files are gone", "Figur.py" not in tree(page) and "Spielfeld.py" not in tree(page))
    check("the class definition is back in main.py", eventually(lambda: "class Figur" in page.locator(".cm-content").inner_text(), 10000))

    check("no page errors", not [e for e in errors if "Failed to load resource" not in e], errors[:5])
    browser.close()

print("\nFAILED: " + ", ".join(failures) if failures else "\nall passed")
sys.exit(1 if failures else 0)
