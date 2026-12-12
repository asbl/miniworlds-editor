"""Browser test of the start-file choice: a project without main.py asks which file starts the program.

Needs network (Pyodide from the CDN, miniworlds from PyPI), `npm run build && npx vite preview --port 4173`
and Python with Playwright. Usage:  python test/entry.py [chromium|firefox]
"""
import os, sys, tempfile
from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(__file__))
from support import FILES_FIRST, check, console, eventually, failures

URL = "http://localhost:4173/"
BROWSER = sys.argv[1] if len(sys.argv) > 1 else "chromium"

root = tempfile.mkdtemp(prefix="mw-entry-")
choice = os.path.join(root, "Auswahl")
os.makedirs(choice)
open(os.path.join(choice, "start.py"), "w").write('print("aus start.py")\n')
open(os.path.join(choice, "helfer.py"), "w").write("X = 1\n")
single = os.path.join(root, "Einzeln")
os.makedirs(single)
open(os.path.join(single, "allein.py"), "w").write('print("aus allein.py")\n')


def dialog_text(page):
    return page.inner_text("dialog[open]") if page.locator("dialog[open]").count() else ""


with sync_playwright() as p:
    browser = getattr(p, BROWSER).launch()
    ctx = browser.new_context(locale="de-DE", viewport={"width": 1300, "height": 800})
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.add_init_script(FILES_FIRST)
    page.goto(URL)
    page.wait_for_selector(".cm-content")

    # ---- a folder with several .py files and no main.py
    page.locator("input[webkitdirectory]").set_input_files(choice)
    check("importing already asks which Python file starts the project", eventually(lambda: "Startdatei wählen" in dialog_text(page), 20000), dialog_text(page))
    check("the import offers both Python files", "start.py" in dialog_text(page) and "helfer.py" in dialog_text(page), dialog_text(page))
    page.locator("dialog[open]").get_by_role("button", name="Abbrechen").click()
    check("cancelling the choice keeps the imported project", eventually(lambda: "Auswahl" in page.inner_text(".topbar"), 10000))

    # ---- cancel: nothing runs
    page.click(".toolbar .run")
    check("Start asks which file is the starter", eventually(lambda: "Startdatei wählen" in dialog_text(page), 10000), dialog_text(page))
    check("all Python files are offered", "start.py" in dialog_text(page) and "helfer.py" in dialog_text(page), dialog_text(page))
    page.locator("dialog[open]").get_by_role("button", name="Abbrechen").click()
    check("cancelling runs nothing", eventually(lambda: page.locator("dialog[open]").count() == 0, 5000) and "aus start.py" not in console(page), console(page))

    # ---- choose one: it runs
    page.click(".toolbar .run")
    eventually(lambda: "Startdatei wählen" in dialog_text(page), 10000)
    page.locator("dialog[open] label.inline", has_text="start.py").click()
    page.locator("dialog[open] button.primary").click()
    check("the chosen file runs", eventually(lambda: "aus start.py" in console(page), 60000), console(page)[-200:])
    check("and the program ends", eventually(lambda: "Programm beendet" in console(page), 10000), console(page)[-200:])

    # ---- remembered: the next Start runs the same file without asking
    page.click(".toolbar .run")
    check("the choice is remembered: no dialog, same file again", eventually(lambda: console(page).count("aus start.py") == 2, 60000) and page.locator("dialog[open]").count() == 0, console(page)[-200:])
    check("the choice is stored as the project's entry", page.evaluate("JSON.parse(localStorage.getItem('miniworlds-editor.settings.Auswahl') || '{}').entry") == "start.py")

    # ---- sharing: the link carries the chosen start file and plays it
    page.get_by_role("button", name="Projekt:").click()
    page.get_by_role("menuitem", name="Teilen als Link").click()
    dialog = page.locator("dialog[open]")
    check("the share dialog opens", eventually(lambda: dialog.locator(".share-link").count() == 1, 5000))
    link = dialog.locator(".share-link").input_value()
    dialog.get_by_role("button", name="OK").click()
    page.wait_for_selector("dialog[open]", state="detached")
    play = ctx.new_page()
    perrors = []
    play.on("pageerror", lambda e: perrors.append(str(e)))
    play.goto(link)
    check("the play page runs the chosen start file", eventually(lambda: "aus start.py" in (play.locator(".play-console").text_content() or ""), 120000), (play.locator(".play-console").text_content() or "")[-300:])
    check("no page errors on the play page", not perrors, str(perrors[:3]))

    # ---- opening the played game in the editor keeps the chosen start file
    play.get_by_role("button", name="Im Editor öffnen").click()
    play.wait_for_selector(".cm-content", timeout=30000)
    check("the copy is a project of its own", eventually(lambda: "Auswahl 2" in play.inner_text(".topbar"), 10000), play.inner_text(".topbar"))
    play.click(".toolbar .run")
    check("the copy starts without asking", eventually(lambda: "aus start.py" in play.inner_text(".console-lines"), 120000) and play.locator("dialog[open]").count() == 0, play.inner_text(".console-lines")[-200:])
    play.close()

    # ---- the chosen file is marked and can be changed through the file actions
    check("the start file is marked", page.locator(".tree .row", has_text="start.py").locator(".start-file-badge").is_visible())
    page.get_by_role("button", name="Aktionen für helfer.py", exact=True).click()
    page.get_by_role("menuitem", name="Als Startdatei festlegen").click()
    check("the marker moves to the new start file", eventually(lambda: page.locator(".tree .row", has_text="helfer.py").locator(".start-file-badge").is_visible(), 5000))
    page.reload()
    # The copy opened in the other tab was the last project opened in this browser.
    page.get_by_role("button", name="Projekt:").click()
    page.get_by_role("menuitem", name="Projekt öffnen …", exact=True).click()
    chooser = page.get_by_role("dialog", name="Projekt öffnen")
    chooser.get_by_role("radio", name="Auswahl", exact=True).check()
    chooser.get_by_role("button", name="Projekt öffnen", exact=True).click()
    check("the new start file stays selected after reload", eventually(lambda: page.locator(".tree .row", has_text="helfer.py").locator(".start-file-badge").is_visible(), 10000))
    page.locator(".tree .row-main", has_text="helfer.py").click()
    page.locator(".cm-content").press("Control+a")
    page.keyboard.insert_text('print("aus helfer.py")')
    page.click(".toolbar .run")
    check("Start runs the newly selected file", eventually(lambda: "aus helfer.py" in console(page), 60000))

    # ---- a backup restores the chosen file without converting the project
    page.get_by_role("button", name="Projekt:").click()
    with page.expect_download() as downloaded:
        page.get_by_role("menuitem", name="ZIP herunterladen", exact=True).click()
    page.locator('input[accept=".zip,application/zip"]').set_input_files({
        "name": "Sicherung.zip", "mimeType": "application/zip", "buffer": downloaded.value.path().read_bytes(),
    })
    page.locator("dialog[open]").get_by_role("button", name="OK", exact=True).click()
    check("the restored backup starts with the same file", eventually(lambda:
          "Sicherung" in page.inner_text(".topbar") and
          page.locator(".tree .row", has_text="helfer.py").locator(".start-file-badge").is_visible(), 10000))
    check("backup metadata stays out of the project files", not any(name in page.locator(".tree").inner_text() for name in ("project.toml", "miniworlds-editor-backup")))

    # ---- a single .py file: no question at all
    page.locator("input[webkitdirectory]").set_input_files(single)
    check("import selects the only Python file", eventually(lambda: "Einzel" in page.inner_text(".topbar") and page.locator("dialog[open]").count() == 0, 20000), page.inner_text(".topbar"))
    page.click(".toolbar .run")
    check("a single Python file starts without asking", eventually(lambda: "aus allein.py" in console(page), 60000) and page.locator("dialog[open]").count() == 0, console(page)[-200:])

    check("no page errors", not [e for e in errors if "Failed to load resource" not in e], errors[:5])
    browser.close()

print("\nFAILED: " + ", ".join(failures) if failures else "\nall passed")
sys.exit(1 if failures else 0)
