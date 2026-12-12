"""Headless-Browser-Test des Editor-Kerns (Meilenstein 1).

Voraussetzung: `npm run build && npx vite preview --port 4173` läuft und ein Python mit Playwright
(z. B. ~/code-git/course-sync/.venv). Aufruf:  python test/smoke.py [chromium|firefox]
"""
import io, sys, zipfile
from playwright.sync_api import sync_playwright, expect

URL = "http://localhost:4173/"
SEEN_WELCOME = "localStorage.setItem('miniworlds-editor.welcomed', '1')"  # the first-visit card is not what this test is about
BROWSER = sys.argv[1] if len(sys.argv) > 1 else "chromium"
failures = []


def check(name, condition, detail=""):
    print(("ok   " if condition else "FAIL ") + name + (f"  [{detail}]" if detail and not condition else ""))
    if not condition:
        failures.append(name)


def make_png():
    import struct, zlib
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))
    raw = b"\x00" + bytes([200, 60, 60, 255])  # one red pixel
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", 1, 1, 8, 6, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


def eventually(fn, timeout=4000, step=100):
    """Poll `fn` until truthy (UI updates are asynchronous)."""
    import time
    end = time.time() + timeout / 1000
    while time.time() < end:
        try:
            if fn():
                return True
        except Exception:
            pass
        time.sleep(step / 1000)
    return False


def editor_has(page, text):
    return eventually(lambda: text in page.inner_text(".cm-content"))


def menu(page, button_text, item_text):
    page.locator(".menu-button", has_text=button_text).first.click()
    page.get_by_role("menuitem", name=item_text).click()


def sidebar_files(page):
    return [t.strip().lstrip("▾▸").strip() for t in page.locator(".tree .row-main").all_inner_texts()]


def fill_dialog(page, **fields):
    dialog = page.locator("dialog[open]")
    for label, value in fields.items():
        dialog.get_by_label(label.replace("_", " ")).fill(value)
    return dialog


with sync_playwright() as p:
    browser = getattr(p, BROWSER).launch()
    ctx = browser.new_context(accept_downloads=True, locale="de-DE")
    page = ctx.new_page()
    page.add_init_script(SEEN_WELCOME)
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.goto(URL)
    page.wait_for_selector(".cm-content")

    # --- first start: starter project with class files, German UI
    check("german UI by default", "Dateien" in page.inner_text(".sidebar-tabs"))
    check("starter project name", "Mein Projekt" in page.inner_text(".topbar"))
    page.get_by_role("button", name="Projekt:").click()
    project_menu = page.get_by_role("menu")
    labels = [label.strip() for label in project_menu.get_by_role("menuitem").all_inner_texts()]
    check("new, open and import lead the project menu", labels[:3] == ["Neues Projekt …", "Projekt öffnen …", "Projekt importieren …"], labels)
    check("sharing and downloads are grouped before project management", labels[3:7] == ["Teilen als Link …", "ZIP herunterladen", "Umbenennen …", "Duplizieren"], labels)
    check("project tools have their own heading", project_menu.locator(".menu-heading").text_content() == "Projektwerkzeuge")
    page.keyboard.press("Escape")
    selected = lambda: page.locator(".sidebar-tabs [role=tab][aria-selected=true]").inner_text()
    check("the class diagram is the first sidebar tab", selected() == "Klassen" and page.locator(".uml-panel").count() == 1, selected())
    page.get_by_role("button", name="Einstellungen").click()
    dialog = page.locator("dialog[open]")
    dialog.get_by_label("Dateien").check()
    dialog.get_by_role("button", name="OK").click()
    page.wait_for_selector("dialog[open]", state="detached")
    page.reload()
    page.wait_for_selector(".cm-content")
    check("the setting brings the file tree first", eventually(lambda: selected() == "Dateien"), selected())
    files = sidebar_files(page)
    check("tree shows classes/ + main.py + project.toml", {"classes", "main.py", "project.toml"} <= set(files), files)
    check("main.py opened first", "main.py" in page.inner_text(".tabs"))
    check("main.py imports starter classes", editor_has(page, "from classes.Spielfeld import Spielfeld"))

    # --- edit + autosave + reload persistence
    page.click(".cm-content")
    page.keyboard.press("Control+End")
    page.keyboard.type("# persisted")
    check("dirty marker while typing", page.locator(".tab .dot").count() == 1)
    page.wait_for_timeout(900)
    check("dirty marker gone after autosave", page.locator(".tab .dot").count() == 0)
    page.reload()
    page.wait_for_selector(".cm-content")
    check("edit survives reload (OPFS)", editor_has(page, "# persisted"))
    check("storage reported (and that it is only this device)", "nur auf diesem gerät" in page.inner_text(".status").lower())

    # --- new class via dialog: file + import in main.py
    menu(page, "Hinzufügen", "Neue Klasse")
    dialog = page.locator("dialog[open]")
    dialog.get_by_label("Klassenname").fill("class")
    dialog.get_by_role("button", name="Anlegen").click()
    check("reserved word rejected", "reserviert" in dialog.inner_text())
    dialog.get_by_label("Klassenname").fill("Krabbe")
    dialog.get_by_role("button", name="Anlegen").click()
    page.wait_for_selector("dialog[open]", state="detached")
    check("class tab opened", eventually(lambda: "classes/Krabbe.py" in page.inner_text(".tabs")))
    check("class file content", editor_has(page, "class Krabbe(mw.Circle):"))
    page.locator(".tab-name", has_text="main.py").click()
    check("import added to main.py", editor_has(page, "from classes.Krabbe import Krabbe"))

    # --- the Python settings dialog still opens: it is rendered only while open, so the hook that opens it
    # must react to that and not just to the first mount (an unopened <dialog> is display: none)
    menu(page, "Projekt:", "Python-Einstellungen …")
    python_dialog = page.locator("dialog.python-settings")
    check("python settings dialog opens", eventually(lambda: python_dialog.count() == 1 and python_dialog.is_visible()))
    check("python settings dialog is modal", python_dialog.evaluate("d => d.matches(':modal')"))
    python_dialog.get_by_role("button", name="Schließen").click()
    check("python settings dialog closes", eventually(lambda: python_dialog.count() == 0))
    check("closing it hands the focus back to the project menu", eventually(lambda: "menu-button" in (page.evaluate("document.activeElement?.className") or "")))
    page.click(".cm-content")  # the next shortcut belongs to the editor, not to the menu button that has the focus now

    # --- project-wide search and replace
    page.keyboard.press("Control+Shift+F")
    page.get_by_placeholder("Suchen").fill("Krabbe")
    page.wait_for_selector(".hit")
    info = page.inner_text(".search-info")
    check("search finds hits in 2 files", "2 Dateien" in info, info)
    page.locator(".search-replace summary").click()
    page.get_by_placeholder("Ersetzen durch").fill("Wurm")
    page.get_by_role("button", name="Alle ersetzen").click()
    page.locator("dialog[open]").get_by_role("button", name="OK").click()
    page.wait_for_selector("dialog[open]", state="detached")
    check("replace updates open main.py", editor_has(page, "from classes.Wurm import Wurm"))
    page.get_by_role("tab", name="Dateien").click()

    # --- rename + delete (with import cleanup)
    actions = page.get_by_role("button", name="Aktionen für classes/Krabbe.py", exact=True)
    actions.focus()
    page.keyboard.press("ArrowDown")
    start_action = page.get_by_role("menuitem", name="Als Startdatei festlegen", exact=True)
    check("the start-file action is keyboard reachable", start_action.evaluate("e => e === document.activeElement"))
    page.keyboard.press("ArrowDown")
    page.keyboard.press("ArrowDown")
    check("file actions support arrow keys", page.get_by_role("menuitem", name="Löschen", exact=True).evaluate("e => e === document.activeElement"))
    page.keyboard.press("Escape")
    check("closing the menu returns keyboard focus", actions.evaluate("e => e === document.activeElement"))
    actions.click()
    start_action.click()
    check("a nested Python file can be marked as the start file", eventually(lambda: page.locator(".tree .row", has_text="Krabbe.py").locator(".start-file-badge").is_visible()))
    page.locator(".tree .row-main", has_text="project.toml").click()
    check("the start file is written to the project manifest", editor_has(page, 'entry = "classes/Krabbe.py"'))
    page.get_by_role("button", name="Aktionen für main.py", exact=True).click()
    start_action.click()
    check("changing the start file refreshes the open manifest", editor_has(page, 'entry = "main.py"'))
    actions.click()
    page.get_by_role("menuitem", name="Umbenennen", exact=True).click()
    d = page.locator("dialog[open]")
    d.get_by_label("Dateiname").fill("classes/Wurm.py")
    d.get_by_role("button", name="OK").click()
    page.wait_for_selector("dialog[open]", state="detached")
    check("renamed file in tree", eventually(lambda: "Wurm.py" in sidebar_files(page) and "Krabbe.py" not in sidebar_files(page)), sidebar_files(page))
    check("tab follows rename", eventually(lambda: "classes/Wurm.py" in page.inner_text(".tabs")))
    page.get_by_role("button", name="Aktionen für classes/Wurm.py", exact=True).click()
    page.get_by_role("menuitem", name="Löschen", exact=True).click()
    page.locator("dialog[open]").get_by_role("button", name="Löschen").click()
    page.wait_for_selector("dialog[open]", state="detached")
    check("deleted file gone", eventually(lambda: "Wurm.py" not in sidebar_files(page)))
    page.locator(".tab-name", has_text="main.py").click()
    check("dangling import removed", eventually(lambda: "classes.Wurm" not in page.inner_text(".cm-content") and "welt" in page.inner_text(".cm-content")))

    page.locator(".sidebar input[type=file]").set_input_files({
        "name": "start.py", "mimeType": "text/x-python", "buffer": b"print('alternative')",
    })
    page.get_by_role("button", name="Aktionen für start.py", exact=True).click()
    start_action.click()
    check("the alternate start file is selected", eventually(lambda: page.locator(".tree .row", has_text="start.py").locator(".start-file-badge").is_visible()))
    menu(page, "Hinzufügen", "Neue Klasse")
    dialog = page.locator("dialog[open]")
    check("new class offers an import in the start file", dialog.get_by_label("Import in start.py eintragen").is_checked())
    dialog.get_by_label("Klassenname").fill("TestFigur")
    dialog.get_by_role("button", name="Anlegen").click()
    page.locator(".tree .row-main", has_text="start.py").click()
    check("the class import is written into the start file", editor_has(page, "from classes.TestFigur import TestFigur"))
    page.get_by_role("button", name="Aktionen für start.py", exact=True).click()
    page.get_by_role("menuitem", name="Umbenennen", exact=True).click()
    dialog = page.locator("dialog[open]")
    dialog.get_by_label("Dateiname").fill("spiel.py")
    dialog.get_by_role("button", name="OK").click()
    check("the start file marker follows a rename even with main.py present", eventually(lambda: page.locator(".tree .row", has_text="spiel.py").locator(".start-file-badge").is_visible()))

    # --- upload an image, preview
    page.locator("input[type=file]").first.set_input_files(
        {"name": "krabbe.png", "mimeType": "image/png",
         "buffer": make_png()}
    )
    page.wait_for_selector(".viewer img")
    check("image stored in images/ and previewed", eventually(lambda: "images/krabbe.png" in page.inner_text(".tabs")))

    # --- ZIP export contains the project, import creates a new project
    with page.expect_download() as dl:
        menu(page, "Projekt", "ZIP herunterladen")
    path = dl.value.path()
    names = zipfile.ZipFile(path).namelist()
    check("zip has files", {"main.py", "project.toml", "images/krabbe.png"} <= set(names), names)
    with page.expect_file_chooser() as chooser:
        menu(page, "Projekt", "Projekt importieren …")
        page.get_by_role("button", name="ZIP-Datei auswählen").click()
    chooser.value.set_files({"name": "Gast.zip", "mimeType": "application/zip", "buffer": open(path, "rb").read()})
    page.wait_for_selector("dialog[open]")
    page.locator("dialog[open]").get_by_role("button", name="OK").click()
    page.wait_for_selector("dialog[open]", state="detached")
    check("imported project is open", eventually(lambda: "Gast" in page.inner_text(".topbar")))

    # --- new single-file project, switch back
    menu(page, "Projekt", "Neues Projekt")
    d = page.locator("dialog[open]")
    d.get_by_label("Projektname").fill("Alt")
    d.locator(".project-choices details summary").click()
    d.get_by_label("Einzelne Datei").check()
    d.get_by_role("button", name="Anlegen").click()
    page.wait_for_selector("dialog[open]", state="detached")
    page.wait_for_selector(".badge")
    check("legacy badge", "Einzeldatei" in page.inner_text(".sidebar"))
    legacy_files = set(sidebar_files(page))
    check("legacy has only main.py apart from optional miniworlds metadata", legacy_files - {"miniworlds.json"} == {"main.py"}, legacy_files)
    page.get_by_role("button", name="Hinzufügen").click()
    check("new class disabled for legacy", page.get_by_role("menuitem", name="Neue Klasse …").is_disabled())
    page.keyboard.press("Escape")
    menu(page, "Projekt", "Projekt öffnen")
    chooser = page.get_by_role("dialog", name="Projekt öffnen")
    check("current project is selected in the chooser", chooser.get_by_role("radio", name="Alt", exact=True).is_checked())
    chooser.get_by_role("radio", name="Mein Projekt", exact=True).check()
    chooser.get_by_role("button", name="Projekt öffnen", exact=True).click()
    check("switched back", eventually(lambda: "Mein Projekt" in page.inner_text(".topbar") and "classes" in sidebar_files(page)))
    menu(page, "Projekt", "Projekt öffnen")
    chooser.get_by_role("radio", name="Alt", exact=True).check()
    other_tab = page.context.new_page()
    other_tab.goto(URL)
    other_tab.evaluate("""async () => {
        const root = await navigator.storage.getDirectory()
        await (await root.getDirectoryHandle('projects')).removeEntry('Alt', { recursive: true })
    }""")
    other_tab.close()
    chooser.get_by_role("button", name="Projekt öffnen", exact=True).click()
    check("the picker reports a project removed in another tab", eventually(lambda: "nicht mehr verfügbar" in page.locator("dialog[open]").inner_text(), 5000))
    page.locator("dialog[open]").get_by_role("button", name="OK").click()
    check("opening a missing project keeps the current one", "Mein Projekt" in page.inner_text(".topbar"))
    check("opening a missing project does not recreate it", page.evaluate("""async () => {
        const root = await navigator.storage.getDirectory()
        const projects = await root.getDirectoryHandle('projects')
        return !(await Array.fromAsync(projects.keys())).includes('Alt')
    }"""))

    # --- language switch
    page.get_by_role("button", name="Einstellungen", exact=True).click()
    preferences = page.locator("dialog[open]")
    preferences.get_by_label("Sprache", exact=True).select_option("en")
    preferences.locator("button.primary").click()
    check("english UI", "Files" in page.inner_text(".sidebar-tabs") and "Project" in page.inner_text(".topbar"))
    page.reload()
    page.wait_for_selector(".cm-content")
    check("language persists", "Files" in page.inner_text(".sidebar-tabs"))

    check("no console/page errors", not errors, errors)
    browser.close()

print("\nFAILED: " + ", ".join(failures) if failures else "\nall passed")
sys.exit(1 if failures else 0)
