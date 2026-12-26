"""Runs the checks of a Python lab exercise. The browser lab and the repository's pytest use this same file.

A check is a function named ``test_*`` in ``tests.py`` (values are shown) or ``hidden.py`` (only the result is shown). Its
docstring is the label the learner reads. The learner's code is the module ``work``; evidence is read-only in ``EVIDENCE``.
"""

import importlib
import json
import os
import sys
import time
import traceback

EVIDENCE = os.environ.get("VQ_EVIDENCE", "/evidence")


def path(name):
    return os.path.join(EVIDENCE, name)


def read(name):
    with open(path(name), "rb") as handle:
        return handle.read()


def equal(got, want, what="the result"):
    """Fails with both values in the message, shortened so that a wrong list does not fill the screen."""
    if got != want or isinstance(got, bool) != isinstance(want, bool):
        raise AssertionError(f"{what}: expected {_short(want)}, got {_short(got)}")


def raises(kind, action, what="this input"):
    """Fails unless ``action()`` raises ``kind``. Returns the exception."""
    try:
        got = action()
    except kind as error:
        return error
    except Exception as error:
        raise AssertionError(f"{what}: expected {kind.__name__}, got {type(error).__name__}: {error}") from None
    raise AssertionError(f"{what}: expected {kind.__name__}, but the code returned {_short(got)}")


def _short(value, limit=240):
    text = repr(value)
    return text if len(text) <= limit else f"{text[:limit]}… ({len(text)} characters)"


def _where(error):
    """The learner's own line, if the error passed through it."""
    lines = [frame for frame in traceback.extract_tb(error.__traceback__) if os.path.basename(frame.filename) == "work.py"]
    return f" (work.py, line {lines[-1].lineno})" if lines else ""


def run(name, reveal=True):
    module = importlib.import_module(name)
    checks = [value for key, value in vars(module).items() if key.startswith("test_") and callable(value)]
    results = []
    for check in checks:
        started, message = time.perf_counter(), ""
        try:
            check()
        except AssertionError as error:
            message = str(error) or f"the check failed{_where(error)}"
        except Exception as error:
            message = f"{type(error).__name__}: {error}{_where(error)}"
        results.append({"name": " ".join((check.__doc__ or check.__name__).split()), "passed": not message, "message": message if reveal else "", "ms": round((time.perf_counter() - started) * 1000)})
    return results


def main(hidden=False):
    """Imports ``work`` first, so a syntax error is reported once and not once per check."""
    try:
        importlib.import_module("work")
    except BaseException as error:
        line = getattr(error, "lineno", None) if isinstance(error, SyntaxError) else None
        return json.dumps({"error": f"{type(error).__name__}: {error}{f' (work.py, line {line})' if line and 'line' not in str(error) else _where(error)}", "tests": [], "hidden": None})
    tests = run("tests")
    checked = run("hidden", reveal=False) if hidden and tests and all(item["passed"] for item in tests) else None
    return json.dumps({"error": "", "tests": tests, "hidden": checked})


if __name__ == "__main__":
    print(main(hidden="--hidden" in sys.argv))
