#!/usr/bin/env python3
"""app.js의 순수 함수 테스트를 Node 없이 돌린다 (quickjs 엔진).

    python3 tests/run_js_tests.py

Node가 있으면 `node tests/helpers.test.js` 로 같은 검사를 돌릴 수 있다.
"""

from __future__ import annotations

import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent


def main() -> int:
    try:
        import quickjs
    except ImportError:
        print("quickjs 엔진이 필요합니다: pip install quickjs  (또는 node tests/helpers.test.js)", file=sys.stderr)
        return 2

    logs: list[str] = []
    ctx = quickjs.Context()
    ctx.add_callable("__log", lambda line: logs.append(str(line)))
    ctx.eval("var window = globalThis; var module = {exports: {}}; var console = {log: __log, error: __log};")

    try:
        ctx.eval((ROOT / "app.js").read_text(encoding="utf-8"))
    except Exception as exc:  # noqa: BLE001
        print(f"app.js를 읽지 못했습니다: {exc}", file=sys.stderr)
        return 2

    ctx.eval((ROOT / "tests" / "helpers.test.js").read_text(encoding="utf-8"))

    for line in logs:
        print(line)

    failed = any(line.startswith("FAIL") for line in logs)
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())
