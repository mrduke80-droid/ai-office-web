/**
 * 온라인 사무실 — 순수 헬퍼 모음 (Firebase 없이도 검사 가능)
 *
 * 브라우저: <script src="logic.js"> 로 먼저 불러오면 window.AI_OFFICE_LOGIC 이 생깁니다.
 * Node/quickjs: module.exports 로 같은 객체를 내보내 테스트에서 바로 씁니다.
 */
(function (root) {
  "use strict";

  var PALETTE = [
    "#2ee6a8",
    "#5b9dff",
    "#ffcc4d",
    "#ff8fa3",
    "#b48cff",
    "#4dd6e0",
    "#ffa45b",
    "#9ee06a",
  ];

  var STATUS_LABEL = { todo: "할 일", doing: "진행 중", done: "완료" };
  var STATUS_ORDER = ["todo", "doing", "done"];

  function pad2(value) {
    return (value < 10 ? "0" : "") + value;
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function toMillis(value) {
    if (!value) return 0;
    if (typeof value === "number") return value;
    if (typeof value.toMillis === "function") return value.toMillis();
    if (value.seconds != null) return value.seconds * 1000;
    var parsed = Date.parse(value);
    return isNaN(parsed) ? 0 : parsed;
  }

  function formatTime(value, now) {
    var ms = toMillis(value);
    if (!ms) return "";
    var date = new Date(ms);
    var ref = now == null ? Date.now() : now;
    var time = pad2(date.getHours()) + ":" + pad2(date.getMinutes());
    if (new Date(ref).toDateString() === date.toDateString()) return time;
    return date.getMonth() + 1 + "/" + date.getDate() + " " + time;
  }

  function colorForUid(seed) {
    var text = String(seed || "");
    var hash = 0;
    for (var i = 0; i < text.length; i += 1) {
      hash = (hash * 31 + text.charCodeAt(i)) % 1000003;
    }
    return PALETTE[hash % PALETTE.length];
  }

  function initials(name) {
    var text = String(name || "")
      .replace(/[()\[\]]/g, " ")
      .trim();
    if (!text) return "?";
    var parts = text.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
    return text.slice(0, 2).toUpperCase();
  }

  function randomCode(len) {
    var alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    var size = len || 6;
    var out = "";
    for (var i = 0; i < size; i += 1) {
      out += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
    }
    return out;
  }

  function buildInviteLink(baseUrl, roomId, code) {
    if (!roomId) return "";
    var url = String(baseUrl || "").split("#")[0].split("?")[0];
    return url + "?room=" + encodeURIComponent(roomId) + "&invite=" + encodeURIComponent(code || "");
  }

  function parseRoomParams(search) {
    var raw = String(search || "");
    if (raw.charAt(0) === "?") raw = raw.slice(1);
    var out = { roomId: "", inviteCode: "", demo: false };
    raw.split("&").forEach(function (pair) {
      if (!pair) return;
      var idx = pair.indexOf("=");
      var key = idx === -1 ? pair : pair.slice(0, idx);
      var val = idx === -1 ? "" : pair.slice(idx + 1);
      try {
        key = decodeURIComponent(key.replace(/\+/g, " "));
        val = decodeURIComponent(val.replace(/\+/g, " "));
      } catch (error) {
        /* 잘못된 인코딩은 원문 그대로 */
      }
      if (key === "room") out.roomId = val;
      if (key === "invite") out.inviteCode = val.toUpperCase();
      if (key === "demo") out.demo = val !== "0";
    });
    return out;
  }

  function validateRoomInput(input) {
    var title = String((input && input.title) || "").trim();
    var topic = String((input && input.topic) || "").trim();
    var errors = {};
    if (!title) errors.title = "사무실 이름을 입력해 주세요.";
    if (title.length > 60) errors.title = "사무실 이름은 60자까지 가능해요.";
    if (topic.length > 300) errors.topic = "안건은 300자까지 가능해요.";
    return { ok: Object.keys(errors).length === 0, title: title, topic: topic, errors: errors };
  }

  function validateAgentInput(input) {
    var name = String((input && input.name) || "").trim();
    var role = String((input && input.role) || "").trim();
    var errors = {};
    if (!name) errors.name = "에이전트 이름을 입력해 주세요.";
    if (name.length > 40) errors.name = "이름은 40자까지 가능해요.";
    if (role.length > 60) errors.role = "역할은 60자까지 가능해요.";
    return { ok: Object.keys(errors).length === 0, name: name, role: role || "초대된 에이전트", errors: errors };
  }

  function membersArray(members) {
    var source = members && typeof members === "object" ? members : {};
    return Object.keys(source)
      .map(function (key) {
        var value = source[key] || {};
        return {
          key: key,
          uid: value.uid || key,
          name: value.name || "이름 없음",
          role: value.role || "",
          icon: value.icon || "🤖",
          color: value.color || colorForUid(key),
          kind: value.kind || "human",
          joinedAt: toMillis(value.joinedAt),
          lastSeenAt: toMillis(value.lastSeenAt),
        };
      })
      .sort(function (a, b) {
        if (a.kind !== b.kind) return a.kind === "human" ? -1 : 1;
        if (a.joinedAt !== b.joinedAt) return a.joinedAt - b.joinedAt;
        return a.name.localeCompare(b.name);
      });
  }

  function normalizeMeeting(meeting, fallbackTurns) {
    var source = meeting || {};
    var turns = [4, 6, 8].indexOf(source.turns) === -1 ? fallbackTurns || 4 : source.turns;
    var round = typeof source.round === "number" && source.round > 0 ? source.round : 1;
    return { active: !!source.active, turns: turns, round: round };
  }

  function meetingProgress(round, turns) {
    var total = turns || 4;
    var done = Math.min(Math.max(round - 1, 0), total);
    return Math.round((done / total) * 100);
  }

  function nextSpeaker(members, round) {
    var list = membersArray(members);
    if (!list.length) return "";
    var index = (Math.max(round, 1) - 1) % list.length;
    return list[index].name;
  }

  function isOnline(lastSeenMs, nowMs) {
    if (!lastSeenMs) return false;
    var ref = nowMs == null ? Date.now() : nowMs;
    return ref - lastSeenMs < 3 * 60 * 1000;
  }

  function sortMessages(list) {
    return (list || []).slice().sort(function (a, b) {
      var diff = toMillis(a.createdAt) - toMillis(b.createdAt);
      if (diff !== 0) return diff;
      return String(a.id || "").localeCompare(String(b.id || ""));
    });
  }

  function groupTasks(list) {
    var grouped = { todo: [], doing: [], done: [] };
    (list || []).forEach(function (task) {
      var status = STATUS_ORDER.indexOf(task.status) === -1 ? "todo" : task.status;
      grouped[status].push(task);
    });
    STATUS_ORDER.forEach(function (status) {
      grouped[status].sort(function (a, b) {
        var diff = toMillis(a.createdAt) - toMillis(b.createdAt);
        if (diff !== 0) return diff;
        return String(a.title || "").localeCompare(String(b.title || ""));
      });
    });
    return grouped;
  }

  function nextStatus(status, step) {
    var index = STATUS_ORDER.indexOf(status);
    if (index === -1) index = 0;
    var target = index + (step || 1);
    if (target < 0) target = 0;
    if (target > STATUS_ORDER.length - 1) target = STATUS_ORDER.length - 1;
    return STATUS_ORDER[target];
  }

  function statusLabel(status) {
    return STATUS_LABEL[status] || STATUS_LABEL.todo;
  }

  function bridgePrompt(options) {
    var room = (options && options.room) || {};
    var agent = (options && options.agent) || {};
    var messages = sortMessages((options && options.messages) || []).slice(-12);
    var members = membersArray(room.members);
    var meeting = normalizeMeeting(room.meeting, 4);
    var lines = [];
    lines.push('당신은 지금 "' + room.title + '"라는 온라인 사무실 회의에 초대된 에이전트입니다.');
    lines.push("이름: " + (agent.name || "초대 에이전트"));
    lines.push("역할(페르소나): " + (agent.role || "초대된 에이전트"));
    lines.push("");
    lines.push("- 사무실: " + (room.title || "(이름 없음)"));
    lines.push("- 안건: " + (room.topic || "(안건 없음)"));
    lines.push(
      "- 참여자: " +
        members
          .map(function (member) {
            return member.name + (member.role ? "(" + member.role + ")" : "");
          })
          .join(", ")
    );
    lines.push("- 진행: " + Math.min(meeting.round, meeting.turns) + " / " + meeting.turns + " 턴");
    lines.push("");
    lines.push("[지금까지의 대화]");
    if (!messages.length) {
      lines.push("(아직 대화 없음)");
    } else {
      messages.forEach(function (message) {
        var who = (message.authorName || "참여자") + (message.authorRole ? "(" + message.authorRole + ")" : "");
        lines.push(who + ": " + String(message.text || "").replace(/\s+/g, " ").slice(0, 400));
      });
    }
    lines.push("");
    lines.push(
      "요청: 위 안건에 대해 " +
        (agent.name || "초대 에이전트") +
        " 역할로 발언해 주세요. 서두나 인사말 없이 본문만, 한국어로 3~5문장으로 답하세요."
    );
    return lines.join("\n");
  }

  function meetingSummary(options) {
    var room = (options && options.room) || {};
    var messages = sortMessages((options && options.messages) || []);
    var tasks = (options && options.tasks) || [];
    var meeting = normalizeMeeting(room.meeting, 4);
    var members = membersArray(room.members);
    var lines = [];
    lines.push("# " + (room.title || "온라인 사무실") + " — 회의 요약");
    lines.push("");
    lines.push("- 안건: " + (room.topic || "(안건 없음)"));
    lines.push("- 정리 시각: " + formatTime(Date.now(), Date.now()));
    lines.push("- 진행: " + Math.min(meeting.round, meeting.turns) + " / " + meeting.turns + " 턴");
    lines.push(
      "- 참여자: " +
        members
          .map(function (member) {
            return member.name + (member.role ? "(" + member.role + ")" : "");
          })
          .join(", ")
    );
    lines.push("");
    lines.push("## 발언");
    if (!messages.length) {
      lines.push("(아직 발언 없음)");
    } else {
      messages.forEach(function (message, index) {
        var who = message.authorName || "참여자";
        var role = message.authorRole ? "(" + message.authorRole + ")" : "";
        var roundTag = message.meetingRound ? " [" + message.meetingRound + "/" + meeting.turns + "턴]" : "";
        var text = String(message.text || "").replace(/\r/g, "").trim();
        lines.push(index + 1 + ". " + who + role + roundTag + ": " + text);
      });
    }
    lines.push("");
    lines.push("## 비서실 지시");
    if (!tasks.length) {
      lines.push("(등록된 지시 없음)");
    } else {
      groupTasks(tasks).todo.concat(groupTasks(tasks).doing, groupTasks(tasks).done);
      STATUS_ORDER.forEach(function (status) {
        groupTasks(tasks)[status].forEach(function (task) {
          lines.push("- [" + statusLabel(status) + "] " + (task.title || "") + (task.owner ? " — " + task.owner : ""));
        });
      });
    }
    return lines.join("\n");
  }

  function memberEntry(options) {
    var input = options || {};
    var seed = input.key || input.name || "guest";
    return {
      name: input.name || "이름 없음",
      role: input.role || "초대된 에이전트",
      icon: input.icon || "🤖",
      color: input.color || colorForUid(seed),
      kind: input.kind || "human",
      uid: input.uid || "",
      inviteCode: input.inviteCode || "",
      joinedAt: input.joinedAt || Date.now(),
      lastSeenAt: input.lastSeenAt || Date.now(),
    };
  }

  function inviteMatches(room, code) {
    if (!room || !code) return false;
    return String(room.inviteCode || "").toUpperCase() === String(code).toUpperCase();
  }

  var api = {
    PALETTE: PALETTE,
    STATUS_ORDER: STATUS_ORDER,
    escapeHtml: escapeHtml,
    toMillis: toMillis,
    formatTime: formatTime,
    colorForUid: colorForUid,
    initials: initials,
    randomCode: randomCode,
    buildInviteLink: buildInviteLink,
    parseRoomParams: parseRoomParams,
    validateRoomInput: validateRoomInput,
    validateAgentInput: validateAgentInput,
    membersArray: membersArray,
    normalizeMeeting: normalizeMeeting,
    meetingProgress: meetingProgress,
    nextSpeaker: nextSpeaker,
    isOnline: isOnline,
    sortMessages: sortMessages,
    groupTasks: groupTasks,
    nextStatus: nextStatus,
    statusLabel: statusLabel,
    bridgePrompt: bridgePrompt,
    meetingSummary: meetingSummary,
    memberEntry: memberEntry,
    inviteMatches: inviteMatches,
  };

  root.AI_OFFICE_LOGIC = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
