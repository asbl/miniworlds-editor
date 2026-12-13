"""Image picker regressions. Run python test/images.py [chromium|firefox] [build directory]."""
import sys
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from support import FILES_FIRST, ROOT, Server, set_main


LONG_NAME = "Hintergrund_" + "Lang" * 36 + ".png"
PROGRAM = f'''import miniworlds as mw

class AuditFigur(mw.Actor):
    pass

class AuditWelt(mw.World):
    def on_setup(self):
        self.add_background("images/{LONG_NAME}")

welt = AuditWelt(400, 300)
welt.run()
'''


def class_action(page, name, action):
    head = page.locator(".uml-box").filter(has=page.get_by_text(name, exact=True)).locator(".uml-head")
    head.press("Enter", timeout=60000)
    # the class jump opens the code; on narrow screens that hides the sidebar with the quick actions
    pane_tabs = page.locator(".pane-tabs")
    if pane_tabs.count():
        pane_tabs.get_by_role("tab", name="Dateien").click()
    page.get_by_role("group", name=name, exact=True).get_by_role("button", name=action).press("Enter")


def fail_next_png_write(page):
    page.evaluate("""() => {
      const prototype = FileSystemWritableFileStream.prototype
      const write = prototype.write
      prototype.write = function(data) {
        if (data instanceof Uint8Array && data[0] === 137 && data[1] === 80) {
          prototype.write = write
          return Promise.reject(new DOMException('Simulated quota error', 'QuotaExceededError'))
        }
        return write.apply(this, arguments)
      }
    }""")


build = Path(sys.argv[2]) if len(sys.argv) > 2 else Path(ROOT) / "dist"
Server(build, 4187).start()
with sync_playwright() as p:
    browser = getattr(p, sys.argv[1] if len(sys.argv) > 1 else "chromium").launch()
    page = browser.new_page(locale="de-DE", viewport={"width": 1280, "height": 800})
    page.set_default_timeout(10000)
    page.add_init_script(FILES_FIRST)
    page.goto("http://127.0.0.1:4187/")
    set_main(page, PROGRAM)
    page.get_by_role("tab", name="Klassen").click()
    class_action(page, "AuditFigur", "Kostüme bearbeiten")
    appearance = page.locator(".appearance-dialog")
    add = appearance.get_by_role("button", name="Bild hinzufügen")
    apply = appearance.get_by_role("button", name="Bild übernehmen")
    picker = page.locator(".image-dialog")

    add.press("Enter")
    expect(picker).to_have_attribute("open", "")
    page.keyboard.press("Escape")
    expect(add).to_be_focused()
    page.keyboard.press("Enter")
    picker.get_by_role("button", name="Smiley", exact=True).press("Enter")
    expect(apply).to_be_focused()
    print("ok   keyboard focus after cancel and first selection")

    preview = appearance.locator(".costume-preview img")
    expect(preview).to_be_visible()
    original_url = preview.get_attribute("src")
    appearance.get_by_role("button", name="Bild 1 ändern").click()
    picker.get_by_role("button", name="Bilder im Projekt").click()
    picker.get_by_role("button", name="Bild bearbeiten: images/smiley.png", exact=True).click()
    pixel = page.locator(".pixel-dialog")
    canvas = pixel.locator("canvas")
    original_drawing = canvas.evaluate("canvas => canvas.toDataURL()")
    canvas.click(position={"x": 10, "y": 10})
    page.wait_for_function("old => document.querySelector('.pixel-dialog canvas').toDataURL() !== old", arg=original_drawing)
    edited_drawing = canvas.evaluate("canvas => canvas.toDataURL()")
    fail_next_png_write(page)
    save = pixel.get_by_role("button", name="Verwenden")
    save.click()
    expect(pixel.get_by_role("alert")).to_contain_text("Das Bild konnte nicht gespeichert werden")
    expect(save).to_be_enabled()
    assert canvas.evaluate("canvas => canvas.toDataURL()") == edited_drawing
    pixel.get_by_role("button", name="Rückgängig").click()
    page.wait_for_function("old => document.querySelector('.pixel-dialog canvas').toDataURL() === old", arg=original_drawing)
    canvas.click(position={"x": 10, "y": 10})
    save.click()
    expect(pixel).to_have_count(0)
    expect(picker).to_have_count(0)
    expect(preview).not_to_have_attribute("src", original_url)
    expect(appearance.locator(".costume-change img")).to_have_attribute("src", preview.get_attribute("src"))
    apply.click()
    expect(page.locator(".cm-content")).to_contain_text('self.add_costume("images/smiley.png")')
    print("ok   a write failure preserves drawing and undo, retry updates preview and thumbnail")

    page.evaluate("""async () => {
      const root = await navigator.storage.getDirectory()
      const projects = await root.getDirectoryHandle('projects')
      for await (const project of projects.values()) {
        const images = await project.getDirectoryHandle('images', { create: true })
        await images.getFileHandle('unlesbar.png', { create: true })
        await images.getFileHandle('defekt.png', { create: true })
      }
      const prototype = FileSystemFileHandle.prototype
      const getFile = prototype.getFile
      prototype.getFile = function() {
        if (this.name === 'unlesbar.png') return Promise.reject(new DOMException('Simulated read error', 'NotReadableError'))
        return getFile.apply(this, arguments)
      }
    }""")
    class_action(page, "AuditWelt", "Hintergrund festlegen")
    picker.get_by_role("button", name="Bilder im Projekt").click()
    for name in ("unlesbar.png", "defekt.png"):
        card = picker.locator(".imgcard").filter(has_text=name)
        expect(card).to_be_disabled()
        expect(card).to_contain_text("Bild nicht lesbar")
    expect(picker.get_by_role("button", name="smiley.png", exact=True)).to_be_enabled()
    picker.get_by_role("button", name="Abbrechen").click()
    expect(page.locator(".cm-content")).to_contain_text(f'add_background("images/{LONG_NAME}")')
    print("ok   missing read access and broken image data disable the affected cards")

    page.set_viewport_size({"width": 320, "height": 256})
    hide = page.locator(".loading-banner").get_by_role("button", name="Ausblenden")
    if hide.is_visible():
        hide.click()
    page.locator(".pane-tabs").get_by_role("tab", name="Dateien").click()
    page.get_by_role("tab", name="Klassen").click()
    class_action(page, "AuditWelt", "Hintergrund festlegen")
    expect(picker.get_by_text("Aktuell verwendet: " + LONG_NAME)).to_be_visible()
    assert picker.evaluate("dialog => dialog.scrollWidth <= dialog.clientWidth")
    assert picker.locator(".image-browser").evaluate("area => area.clientHeight > 120")
    meadow = picker.get_by_role("button", name="Wiese", exact=True)
    meadow.scroll_into_view_if_needed()
    expect(meadow).to_be_in_viewport(ratio=0.9)
    meadow.click()
    expect(picker).to_have_count(0)
    page.set_viewport_size({"width": 1280, "height": 800})
    expect(page.locator(".cm-content")).to_contain_text('add_background("images/wiese.png")')
    print("ok   library and selection work at 320 by 256 with a long current filename")

    class_action(page, "AuditWelt", "Hintergrund festlegen")
    fail_next_png_write(page)
    sky = picker.get_by_role("button", name="Himmel", exact=True)
    sky.click()
    expect(picker.get_by_role("alert")).to_contain_text("Das Bild konnte nicht gespeichert werden")
    sky.click()
    expect(page.locator(".cm-content")).to_contain_text('add_background("images/himmel.png")')
    assert page.evaluate("""async () => {
      const root = await navigator.storage.getDirectory()
      const project = await (await root.getDirectoryHandle('projects')).getDirectoryHandle('Mein Projekt')
      const images = await project.getDirectoryHandle('images')
      return (await (await images.getFileHandle('himmel.png')).getFile()).size > 0
    }""")
    print("ok   retrying a failed library write stores a readable file")

    class_action(page, "AuditWelt", "Hintergrund festlegen")
    picker.get_by_role("button", name="Selbst zeichnen").click()
    canvas.click(position={"x": 10, "y": 10})
    fail_next_png_write(page)
    save.click()
    expect(pixel.get_by_role("alert")).to_be_visible()
    pixel.get_by_role("button", name="Abbrechen").click()
    picker.get_by_role("button", name="Bilder im Projekt").click()
    expect(picker.get_by_role("button", name="himmel.png", exact=True)).to_be_visible()
    expect(picker.get_by_text("gezeichnet.png", exact=True)).to_have_count(0)
    picker.get_by_role("button", name="Abbrechen").click()
    print("ok   cancelling a failed new drawing leaves no empty file")

    page.evaluate("""async () => {
      const root = await navigator.storage.getDirectory()
      const project = await (await root.getDirectoryHandle('projects')).getDirectoryHandle('Mein Projekt')
      const images = await project.getDirectoryHandle('images')
      const canvas = document.createElement('canvas')
      canvas.getContext('2d').fillRect(0, 0, canvas.width, canvas.height)
      const jpeg = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg'))
      const stream = await (await images.getFileHandle('foto.jpg', { create: true })).createWritable()
      await stream.write(jpeg)
      await stream.close()
    }""")
    class_action(page, "AuditWelt", "Hintergrund festlegen")
    picker.get_by_role("button", name="Bilder im Projekt").click()
    picker.get_by_role("button", name="Bild bearbeiten: images/foto.jpg", exact=True).click()
    save.click()
    expect(page.locator(".cm-content")).to_contain_text('add_background("images/foto.png")')
    assert page.evaluate("""async () => {
      const root = await navigator.storage.getDirectory()
      const project = await (await root.getDirectoryHandle('projects')).getDirectoryHandle('Mein Projekt')
      const images = await project.getDirectoryHandle('images')
      const jpeg = await (await images.getFileHandle('foto.jpg')).getFile()
      const png = await (await images.getFileHandle('foto.png')).getFile()
      return new Uint8Array(await jpeg.arrayBuffer())[0] === 255 &&
        new Uint8Array(await png.arrayBuffer())[0] === 137
    }""")
    print("ok   editing a JPEG saves a separate PNG and preserves the JPEG")
    browser.close()
