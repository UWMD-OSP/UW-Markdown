"""Long-running Python host for the differential hunter.

Reads one JSON request per line on stdin and answers one JSON line on stdout.
Every command goes through the same `uwmd.main` dispatcher the Python CLI
uses, so a result here is the result of the command line, without the process
start. The validation clock is fixed so that a run is reproducible.
"""
import base64
import io
import json
import os
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "implementations" / "python"))

import uwmd  # noqa: E402
import uwmd_instant  # noqa: E402

CLOCK = datetime(2026, 12, 26, tzinfo=timezone.utc)


class _FixedClock(datetime):
    @classmethod
    def now(cls, tz=None):
        return CLOCK if tz is not None else CLOCK.replace(tzinfo=None)


uwmd_instant.datetime = _FixedClock

# Command name -> argument tail after the file path.
COMMANDS = {
    "parse": [],
    "assess": [],
    "validate": ["--json"],
    "verify-metrics": ["--json"],
    "verify-cash-flows": ["--json"],
    "verify-capital-stack": ["--json"],
    "verify-lease-up": ["--json"],
    "verify-waterfall": ["--json"],
    "verify-reserve-accounts": ["--json"],
    "verify-reserve-draws": ["--json"],
}


_parse = uwmd.parse
_cache = {}


def _parse_once(raw, **options):
    """One parse per document and option set. A request with `fresh` bypasses it,
    and the hunter confirms every disagreement that way before reporting it."""
    key = (bytes(raw), tuple(sorted(options.items())))
    if key not in _cache:
        try:
            _cache[key] = (True, _parse(raw, **options))
        except Exception as error:
            _cache[key] = (False, error)
    ok, value = _cache[key]
    if ok:
        return value
    raise value


def run(command, path):
    started = time.perf_counter()
    result = _run(command, path)
    result["ms"] = round((time.perf_counter() - started) * 1000, 2)
    return result


def _run(command, path):
    try:
        value, status = uwmd.main([command, path, *COMMANDS[command]])
        return {"exit": status, "out": value}
    except RecursionError:
        return {"crash": "RecursionError"}
    except Exception as error:  # an escaped exception is a finding, not a verdict
        return {"crash": type(error).__name__ + ": " + str(error)[:300]}


def main():
    out = sys.stdout.buffer
    sys.stdout = io.TextIOWrapper(io.BytesIO(), encoding="utf-8")  # stray prints never reach the channel
    directory = tempfile.mkdtemp(prefix="uwmd-hunt-")
    for line in sys.stdin.buffer:
        request = json.loads(line)
        path = os.path.join(directory, request.get("name") or "document.uwx.md")
        with open(path, "wb") as handle:
            handle.write(base64.b64decode(request["b64"]))
        _cache.clear()
        uwmd.parse = _parse if request.get("fresh") else _parse_once
        results = {command: run(command, path) for command in request.get("commands") or COMMANDS}
        try:
            text = json.dumps({"id": request["id"], "results": results}, ensure_ascii=True, allow_nan=False)
        except ValueError as error:
            text = json.dumps({"id": request["id"], "results": {"*": {"crash": "unserializable: " + str(error)}}})
        out.write(text.encode("ascii") + b"\n")
        out.flush()
    try:
        os.remove(path)
        os.rmdir(directory)
    except (OSError, UnboundLocalError):
        pass


if __name__ == "__main__":
    main()
