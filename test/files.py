"""Files-sidebar regressions. Run: python test/files.py [chromium|firefox] against vite preview."""
import json, os, sys
from playwright.sync_api import expect, sync_playwright

from support import FILES_FIRST, ROOT, check, eventually, failures, set_main

URL = os.environ.get("EDITOR_URL", "http://localhost:4173/")
BROWSER = sys.argv[1] if len(sys.argv) > 1 else "chromium"
AXE = os.path.join(ROOT, "node_modules", "axe-core", "axe.min.js")

with sync_playwright() as p:
    browser = getattr(p, BROWSER).launch()
    ctx = browser.new_context(locale="de-DE")
    page = ctx.new_page()
    page.set_default_timeout(10000)
    page.add_init_script(FILES_FIRST)
    page.goto(URL)
    page.wait_for_selector(".tree")

    def row(name):
        return page.locator(".tree .row-main", has_text=name)

    def folder(name):
        return page.locator(".tree .row").filter(has=page.locator(".row-main.dir", has_text=name)).first

    # --- closed folders survive a tab switch and a reload
    folder("classes").locator(".row-main").click()
    check("folder closes", row("Spielfeld.py").count() == 0)
    page.get_by_role("tab", name="Klassen").click()
    page.get_by_role("tab", name="Dateien").click()
    check("folder stays closed after a tab round trip", row("Spielfeld.py").count() == 0)
    page.reload()
    page.wait_for_selector(".tree")
    check("folder stays closed after a reload", row("Spielfeld.py").count() == 0)
    folder("classes").locator(".row-main").click()

    # --- right click and the keyboard shortcuts open the same actions
    page.locator(".tree .row-main", has_text="main.py").click(button="right")
    check("right click opens the actions", page.locator(".context-menu").count() == 1)
    items = page.locator(".context-menu button").all_inner_texts()
    check("the actions contain rename and delete", "Umbenennen" in items and "Löschen" in items, items)
    page.keyboard.press("Escape")
    main = row("main.py")
    main.focus()
    page.keyboard.press("Shift+F10")
    check("Shift+F10 opens the actions", page.locator(".context-menu").count() == 1)
    page.keyboard.press("Escape")
    main.focus()
    page.keyboard.press("ContextMenu")
    check("the menu key opens the actions", page.locator(".context-menu").count() == 1)
    page.keyboard.press("Escape")

    # --- folder actions create in that folder
    folder("classes").locator(".file-actions").click()
    check("the folder menu offers a new file here", page.get_by_role("menuitem", name="Neue Datei hier …").count() == 1)
    check("the folder menu offers a new class here", page.get_by_role("menuitem", name="Neue Klasse hier …").count() == 1)
    page.get_by_role("menuitem", name="Neue Datei hier …").click()
    dialog = page.locator("dialog[open]")
    prefill = dialog.locator("input").first.input_value()
    check("the new-file dialog is prefilled with the folder", prefill == "classes/", prefill)
    page.keyboard.press("Escape")
    page.wait_for_selector("dialog[open]", state="detached")

    # --- filter by name, with the parent folder kept
    search = page.get_by_role("searchbox", name="Dateien filtern …")
    search.fill("spiel")
    check("the filter finds the file", row("Spielfeld.py").count() == 1)
    check("the filter hides other files", row("main.py").count() == 0)
    search.fill("")

    # --- tree roles and arrow-key navigation
    check("the list is a tree", page.locator("ul.tree").get_attribute("role") == "tree")
    check("rows are tree items", page.locator(".tree li").first.get_attribute("role") == "treeitem")
    page.locator(".tree .row-main").first.focus()
    page.keyboard.press("ArrowDown")
    check("ArrowDown moves to the next row", eventually(lambda: page.evaluate("document.activeElement?.id") == "file-row-1"))

    # --- a file dropped on a folder stays there
    page.evaluate("""() => {
      const row = [...document.querySelectorAll('.tree .row')].find(el => el.dataset.path === 'classes')
      const data = new DataTransfer()
      data.items.add(new File(['print(1)\\n'], 'dropped.py', { type: 'text/x-python' }))
      row.dispatchEvent(new DragEvent('dragover', { bubbles: true, dataTransfer: data }))
      row.dispatchEvent(new DragEvent('drop', { bubbles: true, dataTransfer: data }))
    }""")
    check("the dropped file lands in the folder", eventually(lambda: row("dropped.py").count() == 1))

    # --- collapse all and expand all
    page.get_by_role("button", name="Alle Ordner einklappen").click()
    check("collapse all closes the folder", row("dropped.py").count() == 0)
    page.get_by_role("button", name="Alle Ordner ausklappen").click()
    check("expand all opens the folder", row("dropped.py").count() == 1)

    # --- the new tree roles must not introduce accessibility violations
    if not page.evaluate("typeof axe !== 'undefined'"):
        page.add_script_tag(path=AXE)
    found = page.evaluate("""axe.run(document, { resultTypes: ['violations'] }).then(r =>
        r.violations.map(v => v.id + ' (' + v.impact + '): ' + v.nodes.map(n => n.target.join(' ')).slice(0, 3).join(' | ')))""")
    check("no accessibility violations in the files tab", found == [], json.dumps(found))

    expect(page.locator(".tabs .tab.active .tab-name")).to_contain_text(".py")
    sidebar = page.locator(".sidebar-tabs")
    files = sidebar.get_by_role("tab", name="Dateien")
    classes = sidebar.get_by_role("tab", name="Klassen")
    tools = sidebar.get_by_role("button", name="Werkzeuge")
    panel = page.locator("#sidebar-panel")
    for name in ("Bausteine", "Referenz", "Suchen", "Verlauf"):
        files.focus()
        page.keyboard.press("Tab")
        page.keyboard.press("Tab")
        expect(tools).to_be_focused()
        page.keyboard.press("Enter")
        sidebar.get_by_role("menuitem", name=name, exact=True).press("Enter")
        expect(panel).to_have_accessible_name(name)
        if name in ("Bausteine", "Suchen"):
            expect(panel.get_by_role("searchbox")).to_be_focused()
            page.keyboard.press("Shift+Tab")
        expect(tools).to_be_focused()
        page.keyboard.press("Shift+Tab")
        expect(files).to_be_focused()
        page.keyboard.press("Enter")
        expect(files).to_have_attribute("aria-selected", "true")
    page.keyboard.press("ArrowRight")
    expect(classes).to_be_focused()
    page.keyboard.press("Home")
    expect(files).to_be_focused()

    row("main.py").click()
    page.set_viewport_size({"width": 390, "height": 800})
    page.locator(".cm-content").click()
    page.keyboard.press("Control+Shift+f")
    expect(panel.get_by_role("searchbox", name="Suchen")).to_be_focused()
    expect(page.locator(".cm-search")).to_have_count(0)
    page.set_viewport_size({"width": 1366, "height": 800})

    page.get_by_role("button", name="Einstellungen", exact=True).click()
    dialog.get_by_label("Bausteine", exact=True).check()
    dialog.get_by_role("button", name="OK").click()
    page.get_by_role("button", name="Projekt:").click()
    page.get_by_role("menuitem", name="Neues Projekt").click()
    dialog.get_by_label("Projektname").fill("Einzeldatei")
    dialog.locator(".project-choices details summary").click()
    dialog.get_by_label("Einzelne Datei").check()
    dialog.get_by_role("button", name="Anlegen").click()
    expect(page.locator(".sidebar .badge")).to_be_visible()
    expect(panel.get_by_role("searchbox", name="Baustein suchen")).to_be_visible()
    files.click()
    set_main(page, "import miniworlds as mw\n\nclass Figur(mw.Actor):\n    pass\n\nfigur = Figur((50, 50))\n")
    expect(classes).to_be_visible(timeout=90000)
    sidebar.get_by_role("tab", name="Objekte").click()
    panel.get_by_role("button", name="Klasse Figur", exact=True).click()
    expect(classes).to_have_attribute("aria-selected", "true")
    expect(panel).to_have_accessible_name("Klassen")

    browser.close()

sys.exit(1 if failures else 0)
