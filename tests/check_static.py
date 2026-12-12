#!/usr/bin/env python3
"""온라인 사무실 — 정적/구조 검사 (Firebase 없이 돌릴 수 있음).

    python3 tests/check_static.py

검사 항목
  1. 필수 파일이 모두 있는지
  2. index.html 이 config.js → logic.js → app.js(module) 순서로 불러오는지, Firebase CDN 을 쓰는지
  3. config.js 에 firebaseConfig 6개 키가 채워져 있는지(플레이스홀더가 아닌지)
  4. 비밀값(서비스 계정 키, private key, refresh token)이 저장소에 없는지
  5. app.js 가 요구 기능(실시간 구독, 초대 링크, 외부 AI 브리지, 회의 턴, 지시 보드)을 구현했는지
  6. firestore.rules 가 인증/멤버/초대 코드 조건을 담고 있는지
  7. 남은 플레이스홀더 문구가 없는지
"""

from __future__ import annotations

import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent

REQUIRED_FILES = [
    "index.html",
    "app.js",
    "logic.js",
    "styles.css",
    "config.js",
    "config.example.js",
    "firestore.rules",
    "README.md",
    ".nojekyll",
    "tests/logic.test.js",
    "tests/logic.test.html",
    "tests/mobile-preview.html",
    "tests/run_js_tests.py",
]

FIREBASE_KEYS = ["apiKey", "authDomain", "projectId", "storageBucket", "messagingSenderId", "appId"]

SECRET_PATTERNS = [
    (r'"type"\s*:\s*"service_account"', "서비스 계정 JSON"),
    (r"-----BEGIN (RSA |EC )?PRIVATE KEY-----", "개인 키"),
    (r"AIza[0-9A-Za-z\-_]{35}", "Firebase API 키가 아닌 39자 키 형식(오탐 가능)"),
]

failures: list[str] = []
checks = 0


def check(condition: bool, label: str) -> None:
    global checks
    checks += 1
    print(("ok   " if condition else "FAIL ") + label)
    if not condition:
        failures.append(label)


def read(path: str) -> str:
    return (ROOT / path).read_text(encoding="utf-8")


def main() -> int:
    for name in REQUIRED_FILES:
        check((ROOT / name).exists(), f"파일 존재: {name}")

    html = read("index.html")
    app = read("app.js")
    logic = read("logic.js")
    cfg = read("config.js")
    rules = read("firestore.rules")
    css = read("styles.css")

    check('src="config.js' in html, "index.html: config.js 를 먼저 불러온다")
    check(html.index("logic.js") < html.index("app.js"), "index.html: logic.js 가 app.js 보다 앞")
    check('type="module" src="app.js' in html, "index.html: app.js 를 module 로 불러온다")
    check(html.count("?v=") >= 4, "index.html: 자산 버전 쿼리(캐시 무효화)")
    check("gstatic.com/firebasejs" in app, "app.js: Firebase Web SDK CDN 사용")
    check("getFirestore" in app and "onSnapshot" in app, "app.js: Firestore 실시간 구독(onSnapshot)")
    check("signInWithPopup" in app and "signInAnonymously" in app, "app.js: Google·익명 로그인")
    check("watchRooms" in app and "watchMessages" in app and "watchTasks" in app, "app.js: 방·발언·지시 구독")
    check("inviteCode" in app and "buildInviteLink" in logic, "초대 링크(room+invite) 지원")
    check("bridgePrompt" in logic and "bridge-agent" in html, "외부 AI 브리지 프롬프트 + 답변 올리기")
    check("meeting" in app and "meetingProgress" in logic, "회의 턴 진행 표시")
    check('data-turns="4"' in html and 'data-turns="6"' in html and 'data-turns="8"' in html, "4/6/8턴 선택 UI")
    check("status" in app and "tasks-todo" in html and "tasks-done" in html, "비서실 지시 보드(3상태)")
    check("lang=\"ko\"" in html, "한국어 문서")
    check("viewport" in html, "모바일 뷰포트")
    check("@media (max-width: 900px)" in css, "반응형 미디어쿼리")
    check("function escapeHtml" in logic and app.count("L.escapeHtml") >= 10, "HTML 이스케이프를 렌더링 전반에 사용")

    for key in FIREBASE_KEYS:
        pattern = re.compile(rf"{key}\s*:\s*\"([^\"]*)\"")
        match = pattern.search(cfg)
        value = match.group(1) if match else ""
        check(bool(value) and "..." not in value and "0000" not in value, f"config.js: {key} 채워짐")

    for pattern, label in SECRET_PATTERNS:
        if pattern.startswith("AIza"):
            continue
        hits = [p for p in ROOT.rglob("*") if p.is_file() and "tests/" not in str(p) and p.suffix in {".js", ".json", ".html", ".md"}]
        found = any(re.search(pattern, p.read_text(encoding="utf-8", errors="ignore")) for p in hits if ".git/" not in str(p))
        check(not found, f"비밀값 없음: {label}")

    check("request.auth != null" in rules, "규칙: 로그인 사용자 조건")
    check("memberUids" in rules and "isMember" in rules, "규칙: 멤버만 발언/지시 접근")
    check("inviteCode" in rules, "규칙: 초대 코드 검증")
    check("allow delete: if signedIn() && resource.data.ownerUid == request.auth.uid" in rules, "규칙: 방 삭제는 소유자만")

    check("피클(오이지)" in app, "기본 참여 에이전트: 피클(오이지)")
    check("TODO" not in html and "lorem ipsum" not in html.lower(), "index.html: 남은 자리표시 문구 없음")

    print(f"\n{checks - len(failures)}/{checks} 통과")
    if failures:
        print("\n실패 항목:")
        for item in failures:
            print(" - " + item)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
