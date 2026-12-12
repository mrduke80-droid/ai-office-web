/**
 * 온라인 사무실 — logic.js 순수 함수 검사 (엔진 독립)
 *
 * - Node: `node tests/logic.test.js`
 * - Node가 없을 때: `python3 tests/run_js_tests.py` (quickjs)
 * - 브라우저: tests/logic.test.html
 */
(function () {
  "use strict";

  var H = null;
  if (typeof window !== "undefined" && window.AI_OFFICE_LOGIC) {
    H = window.AI_OFFICE_LOGIC;
  } else if (typeof module !== "undefined" && module.exports) {
    H = module.exports;
  } else if (typeof require === "function") {
    try {
      H = require("../logic.js");
    } catch (error) {
      H = {};
    }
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
      results.push("ok   " + name);
    } catch (error) {
      results.push("FAIL " + name + " :: " + error.message);
    }
  }

  var sampleRoom = {
    id: "room1",
    title: "도쿄 원정 준비실",
    topic: "12/15 동선 확정",
    inviteCode: "PICKLE",
    memberUids: ["u1", "agent-pickle"],
    members: {
      u1: { uid: "u1", name: "김의영", role: "사용자", icon: "🙋", color: "#5b9dff", kind: "human", joinedAt: 10, lastSeenAt: 1000 },
      "agent-pickle": { uid: "agent-pickle", name: "피클(오이지)", role: "비서 AI", icon: "🥒", color: "#2ee6a8", kind: "agent", joinedAt: 20 },
    },
    meeting: { active: true, turns: 6, round: 3 },
  };

  var sampleMessages = [
    { id: "b", authorName: "피클(오이지)", authorRole: "비서 AI", text: "두 번째 발언", createdAt: 2000, meetingRound: 2 },
    { id: "a", authorName: "김의영", authorRole: "사용자", text: "첫 발언", createdAt: 1000, meetingRound: 1 },
  ];

  test("escapeHtml: 태그와 따옴표를 모두 막는다", function () {
    eq(H.escapeHtml('<b>"x"&y</b>'), "&lt;b&gt;&quot;x&quot;&amp;y&lt;/b&gt;");
    eq(H.escapeHtml(null), "");
  });

  test("colorForUid: 같은 값은 같은 팔레트 색", function () {
    eq(H.colorForUid("user-1"), H.colorForUid("user-1"));
    ok(H.PALETTE.indexOf(H.colorForUid("user-1")) !== -1, "팔레트 안의 색");
  });

  test("initials: 괄호 이름은 두 글자 약칭", function () {
    eq(H.initials("피클(오이지)"), "피오");
    eq(H.initials("김의영"), "김의");
    eq(H.initials(""), "?");
  });

  test("parseRoomParams: 초대 링크의 room·invite 를 읽는다", function () {
    var parsed = H.parseRoomParams("?room=abc123&invite=pk4x9");
    eq(parsed.roomId, "abc123");
    eq(parsed.inviteCode, "PK4X9");
  });

  test("parseRoomParams: 값이 없으면 빈 문자열", function () {
    var parsed = H.parseRoomParams("");
    eq(parsed.roomId, "");
    eq(parsed.inviteCode, "");
  });

  test("parseRoomParams: demo 플래그", function () {
    eq(H.parseRoomParams("?demo=1").demo, true);
    eq(H.parseRoomParams("?demo=0").demo, false);
  });

  test("buildInviteLink: 기존 쿼리를 지우고 room/invite 를 붙인다", function () {
    var link = H.buildInviteLink("https://mrduke80-droid.github.io/ai-office-web/?x=1#top", "abc", "PK4X9");
    eq(link, "https://mrduke80-droid.github.io/ai-office-web/?room=abc&invite=PK4X9");
  });

  test("validateRoomInput: 이름이 없으면 오류", function () {
    var check = H.validateRoomInput({ title: "  ", topic: "안건" });
    eq(check.ok, false);
    ok(check.errors.title, "이름 오류");
  });

  test("validateRoomInput: 정상 입력은 trim 후 통과", function () {
    var check = H.validateRoomInput({ title: " 새 사무실 ", topic: " 안건 " });
    eq(check.ok, true);
    eq(check.title, "새 사무실");
    eq(check.topic, "안건");
  });

  test("validateAgentInput: 역할이 없으면 기본 역할", function () {
    var check = H.validateAgentInput({ name: "클로드", role: "" });
    eq(check.ok, true);
    eq(check.role, "초대된 에이전트");
  });

  test("membersArray: 사람이 에이전트보다 앞, 참여 순서 유지", function () {
    var list = H.membersArray(sampleRoom.members);
    eq(list.length, 2);
    eq(list[0].name, "김의영");
    eq(list[1].name, "피클(오이지)");
  });

  test("normalizeMeeting: 잘못된 턴 수는 기본 4턴", function () {
    eq(H.normalizeMeeting({ turns: 5, round: 0 }, 4), { active: false, turns: 4, round: 1 });
    eq(H.normalizeMeeting({ active: true, turns: 8, round: 2 }, 4), { active: true, turns: 8, round: 2 });
    eq(H.normalizeMeeting(null, 6).turns, 6);
  });

  test("meetingProgress: 4턴 중 3턴째는 50%", function () {
    eq(H.meetingProgress(3, 4), 50);
    eq(H.meetingProgress(1, 4), 0);
    eq(H.meetingProgress(9, 4), 100);
  });

  test("nextSpeaker: 참여자 순환", function () {
    eq(H.nextSpeaker(sampleRoom.members, 1), "김의영");
    eq(H.nextSpeaker(sampleRoom.members, 2), "피클(오이지)");
    eq(H.nextSpeaker(sampleRoom.members, 3), "김의영");
    eq(H.nextSpeaker({}, 1), "");
  });

  test("isOnline: 3분 이내만 온라인", function () {
    eq(H.isOnline(100000, 100000 + 60000), true);
    eq(H.isOnline(100000, 100000 + 200000), false);
    eq(H.isOnline(0, 100000), false);
  });

  test("sortMessages: createdAt 오름차순", function () {
    var sorted = H.sortMessages(sampleMessages);
    eq(sorted[0].id, "a");
    eq(sorted[1].id, "b");
  });

  test("toMillis: Timestamp·숫자·문자열 모두 처리", function () {
    eq(H.toMillis(1500), 1500);
    eq(H.toMillis({ seconds: 3 }), 3000);
    eq(H.toMillis({ toMillis: function () { return 42; } }), 42);
    eq(H.toMillis(null), 0);
  });

  test("groupTasks: 상태별로 나누고 빈 칸도 만든다", function () {
    var grouped = H.groupTasks([
      { title: "b", status: "done", createdAt: 2 },
      { title: "a", status: "todo", createdAt: 1 },
      { title: "c", status: "기타", createdAt: 3 },
    ]);
    eq(grouped.todo.length, 2);
    eq(grouped.doing.length, 0);
    eq(grouped.done.length, 1);
    eq(grouped.done[0].title, "b");
  });

  test("nextStatus: 앞뒤 이동은 경계에서 멈춘다", function () {
    eq(H.nextStatus("todo", 1), "doing");
    eq(H.nextStatus("doing", 1), "done");
    eq(H.nextStatus("done", 1), "done");
    eq(H.nextStatus("todo", -1), "todo");
  });

  test("statusLabel: 한국어 상태 이름", function () {
    eq(H.statusLabel("doing"), "진행 중");
    eq(H.statusLabel("없는상태"), "할 일");
  });

  test("bridgePrompt: 사무실·안건·참여자·최근 발언을 담는다", function () {
    var prompt = H.bridgePrompt({
      room: sampleRoom,
      messages: sampleMessages,
      agent: { name: "클로드", role: "문서 정리" },
    });
    has(prompt, "도쿄 원정 준비실");
    has(prompt, "12/15 동선 확정");
    has(prompt, "피클(오이지)");
    has(prompt, "첫 발언");
    has(prompt, "문서 정리");
    has(prompt, "3 / 6 턴");
  });

  test("meetingSummary: 발언과 지시를 마크다운으로 정리", function () {
    var summary = H.meetingSummary({
      room: sampleRoom,
      messages: sampleMessages,
      tasks: [{ title: "문진표 제출", status: "doing", owner: "김의영" }],
    });
    has(summary, "# 도쿄 원정 준비실 — 회의 요약");
    has(summary, "## 발언");
    has(summary, "1. 김의영(사용자)");
    has(summary, "## 비서실 지시");
    has(summary, "[진행 중] 문진표 제출 — 김의영");
  });

  test("inviteMatches: 대소문자 무시하고 코드 비교", function () {
    eq(H.inviteMatches(sampleRoom, "pickle"), true);
    eq(H.inviteMatches(sampleRoom, "wrong"), false);
    eq(H.inviteMatches(null, "PICKLE"), false);
  });

  test("memberEntry: 기본값과 초대 코드 보존", function () {
    var entry = H.memberEntry({ name: "클로드", inviteCode: "PK4X9", kind: "agent" });
    eq(entry.name, "클로드");
    eq(entry.inviteCode, "PK4X9");
    eq(entry.kind, "agent");
    ok(entry.color, "색 자동 지정");
  });

  test("randomCode: 6자, 헷갈리는 글자 제외", function () {
    var code = H.randomCode(6);
    eq(code.length, 6);
    ok(!/[IO01]/.test(code), "헷갈리는 글자 없음: " + code);
  });

  var failed = results.filter(function (line) {
    return line.indexOf("FAIL") === 0;
  });

  results.forEach(function (line) {
    if (typeof console !== "undefined" && console.log) console.log(line);
  });

  if (typeof module !== "undefined" && module.exports) {
    module.exports = { results: results, failed: failed.length };
  }
  if (typeof window !== "undefined") {
    window.__AI_OFFICE_TEST_RESULTS = results;
  }
})();
