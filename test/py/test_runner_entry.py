"""Native tests of the run start in src/runtime/runner.py (no browser, no pygame):

    python -m pytest test/py

The runner normally runs inside Pyodide, where `js` is the bridge to the page; here a stub collects the notifications.
"""
import asyncio
import importlib.util
import json
import os
import sys
import types

HERE = os.path.dirname(__file__)

notes = []

js = types.ModuleType("js")
js._mw_notify = lambda kind, payload=None: notes.append((kind, payload))
js._mw_audio = lambda *args, **kwargs: None
js._mw_read_line = lambda prompt: None
js._mw_sync_input_ready = lambda: False
js._mw_read_line_sync = lambda prompt: None
js._mw_canvas_size = lambda width, height: None
sys.modules["js"] = js

spec = importlib.util.spec_from_file_location("mw_runner", os.path.join(HERE, "..", "..", "src", "runtime", "runner.py"))
runner = importlib.util.module_from_spec(spec)
sys.modules["mw_runner"] = runner
spec.loader.exec_module(runner)


def write(root, files):
    for rel, text in files.items():
        path = os.path.join(root, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as handle:
            handle.write(text)


def run(root, entry):
    """Run one program the way the worker does and return the error the page reported (None when it ended cleanly)."""
    notes.clear()
    runner.ROOT = root
    # the runner purges the project's modules for its own root; every test uses a fresh folder, so drop them here
    for name in [name for name in sys.modules if name in ("helfer", "classes") or name.startswith("classes.")]:
        del sys.modules[name]
    saved = asyncio.run
    try:
        asyncio.run(runner.run(entry))
    finally:
        asyncio.run = saved  # run() patches asyncio.run for the pupil's program; the test session must not keep that
    exits = [payload for kind, payload in notes if kind == "exit"]
    assert exits, "the runner reports how a program ended"
    return json.loads(exits[-1])  # the page receives JSON, "null" for a program that ended without an error


def test_program_in_a_subfolder_imports_its_neighbours(tmp_path, capsys):
    """An imported project keeps its program in a folder: `import helfer` next to it has to work."""
    root = str(tmp_path / "project")
    write(root, {
        "Krabbe/main.py": "import helfer\nprint(helfer.WERT)\n",
        "Krabbe/helfer.py": "WERT = 'aus dem Unterordner'\n",
    })
    assert run(root, "Krabbe/main.py") is None
    assert "aus dem Unterordner" in capsys.readouterr().out


def test_program_in_a_subfolder_reads_its_own_files(tmp_path, capsys):
    """Picture and sound paths of such a project belong to its folder, not to the project root."""
    root = str(tmp_path / "project")
    write(root, {
        "Krabbe/main.py": "import os\nprint(os.path.exists('images/hai.png'))\n",
        "Krabbe/images/hai.png": "PNG",
    })
    assert run(root, "Krabbe/main.py") is None
    assert "True" in capsys.readouterr().out


def test_main_py_in_the_root_keeps_working(tmp_path, capsys):
    root = str(tmp_path / "project")
    write(root, {"main.py": "import helfer\nprint(helfer.WERT)\n", "helfer.py": "WERT = 'aus der Wurzel'\n"})
    assert run(root, "main.py") is None
    assert "aus der Wurzel" in capsys.readouterr().out


def test_class_files_of_the_root_stay_importable_from_a_subfolder(tmp_path, capsys):
    """`from classes.X import X` is how this editor's own projects work, also when the program sits deeper."""
    root = str(tmp_path / "project")
    write(root, {
        "Krabbe/main.py": "from classes.Figur import Figur\nprint(Figur().name)\n",
        "classes/Figur.py": "class Figur:\n    name = 'Krabbe'\n",
    })
    assert run(root, "Krabbe/main.py") is None
    assert "Krabbe" in capsys.readouterr().out


def test_an_error_names_the_file_with_its_project_path(tmp_path):
    root = str(tmp_path / "project")
    write(root, {"Krabbe/main.py": "raise ValueError('kaputt')\n"})
    error = run(root, "Krabbe/main.py")
    assert "ValueError: kaputt" in error
    assert "/project/Krabbe/main.py" in error.replace(root, "/project")


def test_asyncio_run_is_redirected_only_while_a_program_runs():
    """The worker itself keeps the real asyncio.run; only the pupil's program gets the scheduling stand-in."""
    real = asyncio.run
    runner._patch_asyncio_run()
    assert asyncio.run is runner._schedule, "inside a run, asyncio.run schedules instead of starting a loop"
    runner._patch_asyncio_run()  # a second run must not record the stand-in as the original
    runner._unpatch_asyncio_run()
    assert asyncio.run is real
    runner._unpatch_asyncio_run()  # nothing left to undo
    assert asyncio.run is real


def test_a_program_that_ends_gives_asyncio_run_back(tmp_path):
    root = str(tmp_path / "project")
    write(root, {"main.py": "print('hallo')\n"})
    real = asyncio.run
    notes.clear()
    runner.ROOT = root
    # no helper here: it restores asyncio.run itself, which would hide a runner that forgets to
    asyncio.run(runner.run("main.py"))
    assert asyncio.run is real, "a finished run leaves no patched asyncio.run behind"
    assert runner._patched_run is None
