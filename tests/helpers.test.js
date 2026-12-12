/**
 * AI 비서실 웹 헬퍼 테스트 (엔진 독립)
 *
 * - 브라우저: tests/helpers.test.html 이 app.js 다음에 이 파일을 불러 결과를 화면에 보여 준다.
 * - Node가 있는 환경: `node tests/helpers.test.js`
 * - Node가 없으면: `python3 tests/run_js_tests.py` (quickjs 엔진 사용)
 */
(function () {
  "use strict";

  var H = null;
  if (typeof window !== "undefined" && window.__aiOfficeHelpers) {
    H = window.__aiOfficeHelpers; // 브라우저: app.js가 먼저 로드된다
  } else if (typeof require === "function") {
    try {
      H = require("../app.js"); // node tests/helpers.test.js
    } catch (error) {
      H = {};
    }
  } else if (typeof module !== "undefined" && module.exports) {
    H = module.exports;
  }
  H = H || {};

  var results = [];

  function eq(actual, expected, label) {
    var a = JSON.stringify(actual);
    var b = JSON.stringify(expected);
    if (a !== b) throw new Error((label || "value") + " → expected " + b + " / got " + a);
  }
  function ok(condition, label) {
    if (!condition) throw new Error(label || "expected truthy");
  }
  function has(text, needle, label) {
    if (String(text).indexOf(needle) === -1) {
      throw new Error((label || "text") + ' → "' + needle + '" 없음: ' + text);
    }
  }
  function test(name, fn) {
    try {
      fn();
      results.push({ name: name, ok: true });
    } catch (error) {
      results.push({ name: name, ok: false, message: error.message });
    }
  }

  test("app.js가 로드되고 헬퍼가 노출된다", function () {
    ok(H && typeof H.parseTurnHeader === "function", "window.__aiOfficeHelpers 없음");
  });

  test("parseTurnHeader: [자동 회의 2/4] 주제와 본문을 나눈다", function () {
    var parsed = H.parseTurnHeader("[자동 회의 2/4] 도쿄 원정 준비\n\n요청: 피클 AI로서 답해 주세요.");
    eq(parsed.index, 2, "index");
    eq(parsed.max, 4, "max");
    eq(parsed.topic, "도쿄 원정 준비", "topic");
    has(parsed.body, "요청:", "body");
  });

  test("parseTurnHeader: 머리말이 없으면 null", function () {
    eq(H.parseTurnHeader("그냥 질문입니다"), null);
  });

  test("stripTurnHeader: 머리말을 떼고 주제만 남긴다", function () {
    eq(H.stripTurnHeader("[자동 회의 1/4] 이번 주 도쿄 원정 준비\n\n요청: ..."), "이번 주 도쿄 원정 준비");
    eq(H.stripTurnHeader("일반 메시지"), "일반 메시지");
  });

  test("1턴은 머리말을 떼고 주제 원문(origin_message)만 보여 준다", function () {
    var meeting = { id: "mtg1", origin_message: "원본 지시 전문입니다. 4턴으로 돌려 줘." };
    var item = {
      meeting_id: "mtg1",
      turn_index: 1,
      message: "[자동 회의 1/4] 이번 주 도쿄 원정 준비\n\n요청: 메타 뮤즈로서 ...",
    };
    eq(H.displayTextForItem(item, meeting), "원본 지시 전문입니다. 4턴으로 돌려 줘.");
    eq(H.displayTextForItem(item, null), "이번 주 도쿄 원정 준비");
  });

  test("2턴 중계문은 가운데 배지 문구로 접힌다", function () {
    var badge = H.relayBadge({ meeting_id: "m", turn_index: 2, max_turns: 4, source: "pickle", status: "pending" });
    eq(badge, "🤝 회의 2/4 · 피클AI에게 전달 중");
    var done = H.relayBadge({ meeting_id: "m", turn_index: 2, max_turns: 4, source: "pickle", status: "done" });
    eq(done, "🤝 회의 2/4 · 피클AI 답변 도착");
    var muse = H.relayBadge({ meeting_id: "m", turn_index: 3, max_turns: 6, source: "agent-room", status: "pending" });
    eq(muse, "🤝 회의 3/6 · 메타 뮤즈에게 전달 중");
  });

  test("메시지마다 회의 n/N 배지가 붙는다", function () {
    eq(H.turnBadge({ meeting_id: "m", turn_index: 3, max_turns: 6 }), "회의 3/6");
    eq(H.turnBadge({ meeting_id: null }), "");
  });

  test("3인 구분: 나는 노랑·피클은 민트·뮤즈는 연보라", function () {
    eq(H.voiceOf("web").key, "me");
    eq(H.voiceOf("web").side, "right");
    eq(H.voiceOf("pickle").key, "pickle");
    eq(H.voiceOf("pickle").label, "피클 AI");
    eq(H.voiceOf("agent-room").key, "muse");
    eq(H.voiceOf("agent-room").label, "메타 뮤즈");
    eq(H.voiceOf("unknown").key, "muse");
  });

  test("턴 수는 4·6·8만 허용하고 기본은 4턴", function () {
    eq(H.clampTurns("6"), 6);
    eq(H.clampTurns(8), 8);
    eq(H.clampTurns(5), 4);
    eq(H.clampTurns(undefined), 4);
  });

  test("자동 회의 전송은 meeting_turns와 source=web을 보낸다", function () {
    eq(H.buildSendPayload({ mode: "meeting", turns: 6, message: " 주제 " }), {
      message: "주제",
      source: "web",
      meeting_turns: 6,
    });
  });

  test("1회 질문 전송은 meeting_turns=1과 고른 대상", function () {
    eq(H.buildSendPayload({ mode: "single", target: "pickle", message: "질문" }), {
      message: "질문",
      source: "pickle",
      meeting_turns: 1,
    });
  });

  test("회의 안내 문구·placeholder가 턴 수에 맞춰 바뀐다", function () {
    has(H.composeHint("meeting", 8, "메타 뮤즈"), "8턴", "hint");
    has(H.composeHint("meeting", 8, "메타 뮤즈"), "번갈아", "hint");
    has(H.composePlaceholder("meeting", 8), "8턴 회의 주제", "placeholder");
    has(H.composeHint("single", 4, "피클 AI"), "피클 AI", "single hint");
    eq(H.composePlaceholder("single", 4), "지시나 질문을 적어 주세요. 한 번만 묻고 답을 받아요.");
  });

  test("상태줄: 대기 중이면 '다음 답변을 기다려요'", function () {
    eq(H.statusLine(1, "14:05"), "다음 답변을 기다려요 · 14:05 확인");
    has(H.statusLine(0, "14:05"), "대기 없음");
    eq(H.statusLine(0, ""), "동기화 준비 중…");
  });

  test("대화 합치기: 1턴 질문 → 답변 → 2턴 배지 → 답변 순서", function () {
    var meeting = { id: "mtg1", origin_message: "원본 지시" };
    var items = [
      {
        id: "1",
        meeting_id: "mtg1",
        turn_index: 1,
        max_turns: 4,
        source: "agent-room",
        status: "done",
        message: "[자동 회의 1/4] 주제\n\n요청: ...",
        reply: "뮤즈 답변",
        created_at: "2026-12-12T05:00:00.000Z",
        replied_at: "2026-12-12T05:01:00.000Z",
      },
      {
        id: "2",
        meeting_id: "mtg1",
        turn_index: 2,
        max_turns: 4,
        source: "pickle",
        status: "done",
        message: "[자동 회의 2/4] 주제\n\n요청: ...",
        reply: "피클 답변",
        created_at: "2026-12-12T05:01:01.000Z",
        replied_at: "2026-12-12T05:02:00.000Z",
      },
    ];
    var nodes = H.mergeConversation(items, [meeting]);
    eq(
      nodes.map(function (node) {
        return node.type;
      }),
      ["question", "reply", "relay", "reply"]
    );
    eq(nodes[0].text, "원본 지시");
    eq(nodes[1].text, "뮤즈 답변");
    eq(nodes[2].item.turn_index, 2);
    eq(nodes[3].text, "피클 답변");
  });

  test("답변이 없으면 말풍선 하나만 만든다", function () {
    var nodes = H.mergeConversation(
      [{ id: "1", meeting_id: null, source: "pickle", status: "pending", message: "질문", reply: null, created_at: "" }],
      []
    );
    eq(nodes.length, 1);
    eq(nodes[0].type, "question");
    eq(nodes[0].text, "질문");
  });

  test("HTML은 이스케이프해서 넣는다", function () {
    eq(H.escapeHtml('<img src=x onerror="alert(1)">'), "&lt;img src=x onerror=&quot;alert(1)&quot;&gt;");
  });

  test("대기 목록 미리보기는 머리말을 떼고 260자로 자른다", function () {
    var preview = H.pendingPreview({ message: "[자동 회의 2/4] 주제\n\n요청: 내용" });
    has(preview, "주제");
    eq(preview.indexOf("[자동 회의"), -1);
  });

  var passed = results.filter(function (result) {
    return result.ok;
  }).length;
  var failed = results.length - passed;
  var summary = "PASS " + passed + " · FAIL " + failed;

  results.forEach(function (result) {
    var line = (result.ok ? "PASS — " : "FAIL — ") + result.name + (result.ok ? "" : " :: " + result.message);
    if (typeof console !== "undefined" && console.log) console.log(line);
  });
  if (typeof console !== "undefined" && console.log) console.log("SUMMARY " + summary);

  if (typeof window !== "undefined") {
    window.__aiOfficeTestResults = results;
    window.__aiOfficeTestSummary = summary;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = { results: results, summary: summary };
  }
})();
