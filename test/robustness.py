"""Robustness browser tests: two tabs, a failed save with backup export, and a hanging boot."""
import sys, time, zipfile
from playwright.sync_api import sync_playwright
from support import FAIL_WRITE

URL = "http://localhost:4173/"
SEEN_WELCOME = "localStorage.setItem('miniworlds-editor.welcomed', '1')"
BROWSER = sys.argv[1] if len(sys.argv) > 1 else "chromium"
failures = []


def check(name, condition, detail=""):
    print(("ok   " if condition else "FAIL ") + name + (f"  [{detail}]" if detail and not condition else ""))
    if not condition:
        failures.append(name)


def eventually(fn, timeout=10000, step=200):
    end = time.time() + timeout / 1000
    while time.time() < end:
        try:
            if fn():
                return True
        except Exception:
            pass
        time.sleep(step / 1000)
    return False


def warnings(page):
    return page.locator(".notice.error:not(.global-error)")


with sync_playwright() as p:
    browser = getattr(p, BROWSER).launch()

    # 1. the same project in two tabs is announced, and the warning goes away when one tab leaves
    ctx = browser.new_context(accept_downloads=True, locale="de-DE")
    ctx.add_init_script(SEEN_WELCOME)
    first = ctx.new_page()
    first.goto(URL)
    first.wait_for_selector(".cm-content")
    second = ctx.new_page()
    second.goto(URL)
    second.wait_for_selector(".cm-content")
    check("both tabs warn about the same project", eventually(lambda: warnings(first).count() == 1 and warnings(second).count() == 1))
    check("warning names another tab", "anderen Tab" in (warnings(first).inner_text() if warnings(first).count() else ""))
    second.close()
    check("warning disappears when the other tab closes", eventually(lambda: warnings(first).count() == 0))
    ctx.close()

    # 2. a failed save stays visible, can be retried, and can be exported with the pending text
    ctx = browser.new_context(accept_downloads=True, locale="de-DE")
    ctx.add_init_script(SEEN_WELCOME)
    ctx.add_init_script(FAIL_WRITE)
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    page.goto(URL)
    page.wait_for_selector(".cm-content")
    page.evaluate("window.__failOnText = '# SAVEFAIL'")
    page.locator(".cm-content").click()
    page.keyboard.press("Control+End")
    page.keyboard.type("\n# SAVEFAIL")
    check("a failed autosave shows the warning", eventually(lambda: warnings(page).count() == 1))
    check("status says the file is not saved", "Nicht gespeichert" in page.locator(".status").inner_text())
    check("no global error banner (failure is handled)", page.locator(".notice.global-error").count() == 0)

    page.evaluate("window.__failOnText = null")
    page.get_by_role("button", name="Erneut versuchen").click()
    check("retry clears the warning", eventually(lambda: warnings(page).count() == 0))
    page.reload()
    page.wait_for_selector(".cm-content")
    check("retried edit survived a reload", eventually(lambda: "# SAVEFAIL" in page.locator(".cm-content").inner_text()))

    page.evaluate("window.__failOnText = '# ZWEITE'")
    page.locator(".cm-content").click()
    page.keyboard.press("Control+End")
    page.keyboard.type("\n# ZWEITE")
    check("a second failure shows the warning again", eventually(lambda: warnings(page).count() == 1))
    with page.expect_download() as download_info:
        page.get_by_role("button", name="Projekt als ZIP sichern").click()
    with zipfile.ZipFile(download_info.value.path()) as archive:
        exported = archive.read("main.py").decode()
    check("ZIP backup contains the unsaved edit", "# ZWEITE" in exported)
    page.evaluate("window.__failOnText = '# BLOCK RELOAD'; window.__failPersistently = true")
    page.locator(".cm-content").click()
    page.keyboard.press("Control+End")
    page.keyboard.type("\n# BLOCK RELOAD")
    page.evaluate("location.hash = 'play=blocked-reload-test'")
    dialog = page.locator("dialog[open]")
    check("a play link does not reload the editor after a failed save", eventually(lambda: "Seite bleibt geöffnet" in dialog.inner_text()))
    check("the unsaved edit is still in the editor", "# BLOCK RELOAD" in page.locator(".cm-content").inner_text())
    with page.expect_download() as download_info:
        dialog.get_by_role("button", name="ZIP herunterladen").click()
    with zipfile.ZipFile(download_info.value.path()) as archive:
        check("the reload dialog exports the pending edit", "# BLOCK RELOAD" in archive.read("main.py").decode())
    page.evaluate("window.__failOnText = null")
    page.get_by_role("button", name="Erneut versuchen").click()
    check("the save can be retried after declining reload", eventually(lambda: warnings(page).count() == 0))
    check("no page/console errors", errors == [], "\n".join(errors[-3:]))
    ctx.close()

    # 3. a boot that never answers is reported after the timeout instead of hanging in "loading"
    ctx = browser.new_context(locale="de-DE")
    ctx.add_init_script(SEEN_WELCOME)
    page = ctx.new_page()
    page.clock.install()
    # a route that never fulfils keeps the Pyodide request pending
    page.route("**/pyodide.mjs", lambda route: None)
    page.goto(URL)
    page.wait_for_selector(".cm-content")
    page.clock.fast_forward(4_000)  # let the warm-up boot start
    page.clock.fast_forward(95_000)
    console = page.eval_on_selector(".console-lines", "e => e.textContent") or ""
    check("boot timeout is reported in the console", "zu lange" in console, console[-300:])
    ctx.close()

    browser.close()

if failures:
    print(f"\n{len(failures)} failure(s): {', '.join(failures)}")
    sys.exit(1)
print("\nall passed")
