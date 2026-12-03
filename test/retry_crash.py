"""Run a browser test, and once more if the browser tab crashed.

Playwright's Chromium sometimes kills the renderer after a reload ("Target crashed", SIGTRAP in a web worker). The cause
is not known; it also happens on older states of the editor. Only a run whose output names such a crash is repeated, and
only once: any other failure, and a second crash, fail as usual.

Usage:  python test/retry_crash.py test/student.py [chromium|firefox] [url]
"""
import subprocess, sys

CRASHES = ("Target crashed", "Page crashed")


def run(args):
    """Run the test, pass its output through, and return (exit code, whether the tab crashed)."""
    crashed = False
    with subprocess.Popen([sys.executable, "-u", *args], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, errors="replace") as test:
        for line in test.stdout:
            print(line, end="", flush=True)
            crashed = crashed or any(text in line for text in CRASHES)
    return test.returncode, crashed


code, crashed = run(sys.argv[1:])
if code and crashed:
    # "::warning::" makes GitHub show the repeat on the run's summary page, so that it does not go unnoticed
    print(f"::warning::the browser tab crashed in {sys.argv[1]}; running it once more", flush=True)
    code, _ = run(sys.argv[1:])
sys.exit(1 if code else 0)
