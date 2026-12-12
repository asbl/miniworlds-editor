"""Browser test of how the experiment mode is offered: labelled mode switch, hint card with start button, the note on a world that starts paused, memory, narrow screens, English.

Needs `npm run build && npx vite preview --port 4173`, Python with Playwright.
Usage:  python test/experiment.py [chromium|firefox]
"""
import sys, time
from playwright.sync_api import sync_playwright

PREP = "localStorage.setItem('miniworlds-editor.prefs', JSON.stringify({sidebar: 'files'})); localStorage.setItem('miniworlds-editor.welcomed', '1')"
URL = "http://localhost:4173/"
BROWSER = sys.argv[1] if len(sys.argv) > 1 else "chromium"
failures = []


def check(name, condition, detail=""):
    print(("ok   " if condition else "FAIL ") + name + (f"  [{detail}]" if detail and not condition else ""), flush=True)
    if not condition:
        failures.append(name)


def eventually(fn, timeout=30000, step=150):
    end = time.time() + timeout / 1000
    while time.time() < end:
        try:
            if fn():
                return True
        except Exception:
            pass
        time.sleep(step / 1000)
    return False


def open_page(browser, locale, width=1400, height=860, errors=None):
    page = browser.new_context(locale=locale, viewport={"width": width, "height": height}).new_page()
    if errors is not None:
        page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script(PREP)
    page.goto(URL)
    page.wait_for_selector(".cm-content")
    return page


def hint(page):
    return page.locator(".experiment-hint")


with sync_playwright() as p:
    browser = getattr(p, BROWSER).launch()
    errors = []

    # --- desktop, German
    page = open_page(browser, "de-DE", errors=errors)
    switch = page.locator(".mode-switch")
    check("mode switch is visible", switch.is_visible())
    check("mode switch has a visible label", "Modus" in page.locator(".world-mode").inner_text())
    check("both modes are named", "Programm" in switch.inner_text() and "Experimentieren" in switch.inner_text(), switch.inner_text())
    check("program mode is the default", switch.get_by_role("button", name="Programm").get_attribute("aria-pressed") == "true")
    check("hint card is shown in program mode", hint(page).is_visible())
    check("hint explains the mode", "pausiert" in hint(page).inner_text(), hint(page).inner_text())

    # --- the class list says where a figure can be placed, and takes the first step (the diagram waits for Python)
    page.get_by_role("tab", name="Klassen").click()
    row = page.locator(".uml-world-hint")
    check("without a world the class list says where to start one", eventually(lambda: row.count() == 1, 240000), "no hint after the diagram loaded")
    check("the row explains that the world starts paused", "pausiert" in row.inner_text(), row.inner_text())
    row.get_by_role("button", name="Experimentieren starten").click()
    check("its button switches to the experiment mode", eventually(lambda: switch.get_by_role("button", name="Experimentieren", exact=True).get_attribute("aria-pressed") == "true", 8000))
    check("the class button starts the world paused", eventually(lambda: page.locator(".world-paused-hint").is_visible(), 60000))
    page.get_by_role("tab", name="Dateien").click()
    page.locator(".mode-switch").get_by_role("button", name="Programm").click()
    check("back in program mode the hint card is there", eventually(lambda: hint(page).is_visible(), 8000))

    hint(page).get_by_role("button", name="Experimentieren starten").click()
    check("hint button switches to the experiment mode", eventually(lambda: switch.get_by_role("button", name="Experimentieren", exact=True).get_attribute("aria-pressed") == "true"))
    check("hint card disappears in experiment mode", eventually(lambda: hint(page).count() == 0))
    check("the hint button starts the world paused", eventually(lambda: page.locator(".world-paused-hint").is_visible(), 60000))
    auto_reload = page.locator(".world-mode").get_by_role("checkbox", name="Bei Änderungen neu starten")
    check("the experiment mode offers the auto reload choice", auto_reload.is_visible() and auto_reload.is_checked())
    auto_reload.uncheck()
    check("switching it off is remembered", page.evaluate("localStorage.getItem('miniworlds-editor.autoreload')") == "off")
    auto_reload.check()
    check("and on again", page.evaluate("localStorage.getItem('miniworlds-editor.autoreload')") == "on")

    page.reload()
    page.wait_for_selector(".cm-content")
    check("the chosen mode is remembered after a reload", eventually(lambda: page.locator(".mode-switch").get_by_role("button", name="Experimentieren", exact=True).get_attribute("aria-pressed") == "true"))
    check("no hint card after reload in experiment mode", hint(page).count() == 0)

    page.locator(".mode-switch").get_by_role("button", name="Programm").click()
    check("switching back shows the hint card again", eventually(lambda: hint(page).is_visible()))

    # --- the card is hidden while a program runs
    page.locator(".tree .row-main", has_text="main.py").click()
    starter_code = page.locator(".cm-content").inner_text()
    page.click(".cm-content")
    page.keyboard.press("Control+A")
    page.keyboard.insert_text("import time\nwhile True:\n    time.sleep(0.1)\n")
    page.locator(".toolbar .run").click()
    check("hint card is hidden while the program runs", eventually(lambda: hint(page).count() == 0, 60000))
    page.locator(".toolbar .run").click()  # stop
    check("hint card returns when the program is stopped", eventually(lambda: hint(page).count() == 1, 30000))

    # --- keyboard: the hint button is reachable and works
    page.locator(".cm-content").press("Control+a")
    page.keyboard.insert_text(starter_code)
    hint(page).get_by_role("button", name="Experimentieren starten").focus()
    page.keyboard.press("Enter")
    check("hint button works with the keyboard", eventually(lambda: page.locator(".world-paused-hint").is_visible(), 60000))
    # --- closing the card is remembered
    page.locator(".mode-switch").get_by_role("button", name="Programm").click()
    check("card is back in program mode", eventually(lambda: hint(page).is_visible()))
    hint(page).get_by_role("button", name="Ausblenden").click()
    check("card can be hidden", eventually(lambda: hint(page).count() == 0))
    page.reload()
    page.wait_for_selector(".cm-content")
    check("hidden card stays hidden after a reload", page.locator(".mode-switch").is_visible() and hint(page).count() == 0)
    check("the mode switch remains the way in", page.locator(".mode-switch").get_by_role("button", name="Experimentieren", exact=True).is_enabled())
    page.context.close()

    # --- a new visit starts in the default mode again, even after experimenting before
    page = open_page(browser, "de-DE")
    check("a fresh visit defaults to program mode", page.locator(".mode-switch").get_by_role("button", name="Programm").get_attribute("aria-pressed") == "true")
    check("the offer comes back in a new tab", eventually(lambda: hint(page).is_visible()))
    page.context.close()

    # --- an engine too old for the experiment mode: no offer, button disabled and explained
    page = open_page(browser, "de-DE", errors=errors)
    page.get_by_role("button", name="Projekt:").click()
    page.get_by_role("menuitem", name="Python-Einstellungen …").click()
    options = page.locator("dialog[open] .python-version select option")
    old = eventually(lambda: options.filter(has_text="eingeschränkt").count() > 0, 60000)
    check("catalog offers a restricted (old) version", old)
    if old:
        page.locator("dialog[open] .python-version select").select_option(label=options.filter(has_text="eingeschränkt").first.inner_text())
        page.locator("dialog[open]").get_by_role("button", name="Schließen").click()
        page.wait_for_selector("dialog[open]", state="detached")
        button = page.locator(".mode-switch").get_by_role("button", name="Experimentieren", exact=True)
        check("experiment button is disabled for an old version", eventually(lambda: button.is_disabled()))
        check("disabled button explains why", "4.4.0.15" in (button.get_attribute("title") or ""))
        check("no hint card for an old version", hint(page).count() == 0)
    page.context.close()

    # --- narrow screen (phone): the hint lives in the world tab and nothing overflows
    page = open_page(browser, "de-DE", width=390, height=800, errors=errors)
    page.locator(".pane-tabs").get_by_role("tab", name="Welt").click()
    check("mode switch is visible beside the world on a phone", page.locator(".world-panel .mode-switch").is_visible())
    check("hint card is shown in the world tab", eventually(lambda: hint(page).is_visible()))
    check("no horizontal page scroll", page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"))
    page.locator(".loading-banner").wait_for(state="hidden", timeout=150000)
    hint(page).get_by_role("button", name="Experimentieren starten").click()
    check("hint button works on a phone", eventually(lambda: hint(page).count() == 0))
    check("the phone shows the paused world", eventually(lambda: page.locator(".world-paused-hint").is_visible(), 60000))
    page.context.close()

    # --- a finger on a small screen: every bar keeps one row, so the world gets the height
    touch = browser.new_context(locale="de-DE", viewport={"width": 390, "height": 613}, has_touch=True)
    page = touch.new_page()
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.add_init_script(PREP)
    page.goto(URL)
    page.wait_for_selector(".cm-content")
    page.locator(".pane-tabs").get_by_role("tab", name="Welt").click()
    tabs = page.locator(".world-tabs").bounding_box()
    check("the drawer's tabs stay in one row under a finger", tabs["height"] < 60, tabs)
    check("the phone needs no sideways scrolling", page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"))
    touch.close()

    # --- the world starts paused: the panel says so, where the run is started, and offers the way on
    page = open_page(browser, "de-DE", errors=errors)
    page.wait_for_function("() => document.querySelector('.world-status')?.textContent.includes('Bereit')", timeout=90000)
    page.evaluate("""() => {
        const getFile = FileSystemFileHandle.prototype.getFile
        let hold = true
        FileSystemFileHandle.prototype.getFile = async function (...args) {
            if (hold && this.name === 'main.py') {
                hold = false
                await new Promise(resolve => { window.releaseStartRead = resolve })
            }
            return getFile.apply(this, args)
        }
    }""")
    hint(page).get_by_role("button", name="Experimentieren starten").click()
    page.wait_for_function("() => typeof window.releaseStartRead === 'function'")
    page.locator(".toolbar").get_by_role("button", name="Stoppen").click()
    page.evaluate("window.releaseStartRead()")
    check("Stop cancels the experiment during preparation", page.locator(".toolbar .run").inner_text().endswith("Starten"))
    page.locator(".mode-switch").get_by_role("button", name="Programm", exact=True).click()
    page.locator(".mode-switch").get_by_role("button", name="Experimentieren", exact=True).click()
    check("the mode switch alone leaves the program stopped", page.locator(".toolbar .run").inner_text().endswith("Starten"))
    page.locator(".toolbar .run").click()
    paused = page.locator(".world-paused-hint")
    check("a paused world is announced beside its controls", eventually(lambda: paused.is_visible(), 180000))
    check("only the uncancelled world started", page.locator(".console-lines").text_content().count("Programm gestartet") == 1)
    check("the status line says the world is paused", page.locator(".world-status").inner_text().startswith("Pausiert") and "Läuft" not in page.locator(".world-status").inner_text(), page.locator(".world-status").inner_text())
    check("one actor is counted in the singular", "1 Figur" in page.locator(".mw-info").inner_text() and "1 Figuren" not in page.locator(".mw-info").inner_text(), page.locator(".mw-info").inner_text())
    check("the note names the reason and the button", all(s in paused.inner_text() for s in ("pausiert", "Weiter")), paused.inner_text())
    check("its tooltip explains the mode", "Experimentieren" in (paused.locator(".world-paused-text").get_attribute("title") or ""), paused.locator(".world-paused-text").get_attribute("title") or "")
    page.locator(".mw-controls").get_by_role("button", name="Weiter").click()
    check("Continue moves the world and takes the note away", eventually(lambda: paused.count() == 0, 30000))
    check("the status line drops the pause", eventually(lambda: "Pausiert" not in page.locator(".world-status").inner_text()))

    # --- a new run pauses again, and the note leads back to the program mode
    page.locator(".toolbar .run").click()  # stop
    page.locator(".toolbar .run").click()  # start again
    check("the note comes back with the next run", eventually(lambda: paused.is_visible(), 120000))
    paused.get_by_role("button", name="Zum Programm-Modus").click()
    check("the note leads back to the program mode",
          eventually(lambda: page.locator(".mode-switch").get_by_role("button", name="Programm", exact=True).get_attribute("aria-pressed") == "true"))

    # --- an X in the corner closes the note, and this tab keeps it closed
    page.locator(".mode-switch").get_by_role("button", name="Experimentieren", exact=True).click()
    page.locator(".toolbar .run").click()
    check("the note is back for the next run", eventually(lambda: paused.is_visible(), 120000))
    paused.get_by_role("button", name="Hinweis ausblenden").click()
    check("the X closes the note", eventually(lambda: paused.count() == 0, 5000))
    page.locator(".toolbar .run").click()  # stop
    page.locator(".toolbar .run").click()  # start again
    world_up = eventually(lambda: "Schritt 0" in page.locator(".mw-info").inner_text(), 120000)
    check("a closed note stays closed in this tab", world_up and paused.count() == 0, page.locator(".mw-info").inner_text())
    page.context.close()

    # --- English
    page = open_page(browser, "en-US", errors=errors)
    check("English labels", "Mode" in page.locator(".world-mode").inner_text() and "Experiment" in page.locator(".mode-switch").inner_text())
    check("English hint", hint(page).get_by_role("button", name="Start experimenting").is_visible())
    page.context.close()

    check("no page errors", not errors, "; ".join(errors[:3]))
    browser.close()

print("\nall passed" if not failures else f"\n{len(failures)} failed: {failures}")
sys.exit(1 if failures else 0)
