/**
 * AI 비서실 대시보드 (GitHub Pages 정적 페이지)
 *
 * - 로그인: Google Identity Services → POST /api/auth/google → 세션 토큰은 sessionStorage에만.
 * - 탭 1 비서실 지시: 대상 선택 + 1회 질문, 25초 폴링, 화면에 뜨면 즉시 ack.
 * - 탭 2 에이전트 채팅방: 28초마다 /api/agent-chat/feed 동기화, 말풍선 대화,
 *   회의 중계문은 가운데 배지로 접어 표시. '정리·되돌리기'는 화면에서만.
 *
 * 이 파일에는 비밀값이 없다. 서버 키는 전부 릴레이 서버 환경변수에 있다.
 */
(function () {
  "use strict";

  var CFG = (typeof window !== "undefined" && window.AI_OFFICE_CONFIG) || {};
  var SEARCH = typeof location !== "undefined" ? String(location.search || "") : "";
  var DEMO = Boolean(CFG.DEMO_MODE) || SEARCH.indexOf("demo") !== -1;
  var BASE = String(CFG.RELAY_BASE_URL || "").replace(/\/+$/, "");
  var CLIENT_ID = String(CFG.GOOGLE_CLIENT_ID || "").trim();

  var POLL_INSTRUCTIONS_MS = 25000;
  var POLL_FEED_MS = 28000;
  var TURN_CHOICES = [4, 6, 8];
  var DEFAULT_TURNS = 4;
  var KEYS = {
    session: "aiOffice.session",
    email: "aiOffice.email",
    mode: "aiOffice.mode",
    turns: "aiOffice.turns",
  };

  var VOICES = {
    web: { key: "me", label: "나", badgeLabel: "나", avatar: "🙋", side: "right" },
    pickle: { key: "pickle", label: "피클 AI", badgeLabel: "피클AI", avatar: "🥒", side: "left" },
    "agent-room": { key: "muse", label: "메타 뮤즈", badgeLabel: "메타 뮤즈", avatar: "🎼", side: "left" },
  };
  var TARGET_LABELS = { web: "비서실(웹)", "agent-room": "메타 뮤즈", pickle: "피클 AI" };

  var storage = {
    get: function (key) {
      try {
        return (typeof sessionStorage !== "undefined" && sessionStorage.getItem(key)) || "";
      } catch (error) {
        return "";
      }
    },
    set: function (key, value) {
      try {
        if (typeof sessionStorage !== "undefined") sessionStorage.setItem(key, String(value));
      } catch (error) {
        /* 저장 불가(사생활 보호 모드 등)면 조용히 넘어간다 */
      }
    },
    remove: function (key) {
      try {
        if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(key);
      } catch (error) {
        /* noop */
      }
    },
  };

  // -------------------------------------------------------------------
  // 순수 도우미 — node 테스트(tests/web_helpers.test.js)에서도 쓴다
  // -------------------------------------------------------------------
  function parseTurnHeader(text) {
    var source = String(text == null ? "" : text);
    var match = /^\[자동 회의 (\d+)\/(\d+)\]\s*(.*)$/.exec(source.split("\n")[0] || "");
    if (!match) return null;
    var body = source.split("\n").slice(1).join("\n").trim();
    return { index: Number(match[1]), max: Number(match[2]), topic: match[3].trim(), body: body };
  }

  function stripTurnHeader(text) {
    var parsed = parseTurnHeader(text);
    return parsed ? parsed.topic : String(text == null ? "" : text);
  }

  function voiceOf(source) {
    return VOICES[source] || { key: "muse", label: source || "알 수 없음", badgeLabel: source || "상대", avatar: "🤖", side: "left" };
  }

  function turnBadge(item) {
    if (!item || !item.meeting_id) return "";
    return "회의 " + item.turn_index + "/" + item.max_turns;
  }

  function relayBadge(item) {
    if (!item) return "";
    var voice = voiceOf(item.source);
    var suffix = item.status === "done" ? voice.badgeLabel + " 답변 도착" : voice.badgeLabel + "에게 전달 중";
    return "🤝 회의 " + item.turn_index + "/" + item.max_turns + " · " + suffix;
  }

  function displayTextForItem(item, meeting) {
    if (!item) return "";
    var parsed = parseTurnHeader(item.message);
    // 1턴 머리말([자동 회의 1/4] 주제:)은 떼고 주제 원문만 보여 준다.
    if (item.meeting_id && Number(item.turn_index) === 1) {
      if (meeting && meeting.origin_message) return String(meeting.origin_message);
      return parsed ? parsed.topic : String(item.message || "");
    }
    return parsed ? parsed.topic : String(item.message || "");
  }

  function clampTurns(value) {
    var turns = Number(value);
    return TURN_CHOICES.indexOf(turns) >= 0 ? turns : DEFAULT_TURNS;
  }

  function buildSendPayload(options) {
    var opts = options || {};
    var mode = opts.mode === "meeting" ? "meeting" : "single";
    return {
      message: String(opts.message == null ? "" : opts.message).trim(),
      source: mode === "meeting" ? "web" : opts.target || "agent-room",
      meeting_turns: mode === "meeting" ? clampTurns(opts.turns) : 1,
    };
  }

  function composePlaceholder(mode, turns) {
    if (mode === "meeting") {
      return clampTurns(turns) + "턴 회의 주제를 적어 주세요. (예: 이번 주 도쿄 원정 동선과 예산)";
    }
    return "지시나 질문을 적어 주세요. 한 번만 묻고 답을 받아요.";
  }

  function composeHint(mode, turns, targetLabel) {
    if (mode === "meeting") {
      return (
        clampTurns(turns) +
        "턴 자동 회의 — 메타 뮤즈(기획)와 피클 AI(검토)가 번갈아 답해요. 마지막 답변이 오면 끝나요."
      );
    }
    return "1회 질문 — " + (targetLabel || "메타 뮤즈") + "에게 한 번 묻고 답을 받아요.";
  }

  function statusLine(pendingCount, lastSyncLabel) {
    if (!lastSyncLabel) return "동기화 준비 중…";
    if (pendingCount > 0) return "다음 답변을 기다려요 · " + lastSyncLabel + " 확인";
    return "대기 없음 · " + lastSyncLabel + " 동기화";
  }

  function mergeConversation(items, meetings) {
    var byId = {};
    (meetings || []).forEach(function (meeting) {
      byId[meeting.id] = meeting;
    });
    var nodes = [];
    (items || []).forEach(function (item) {
      var meeting = item.meeting_id ? byId[item.meeting_id] : null;
      var isRelay = Boolean(item.meeting_id) && Number(item.turn_index) >= 2;
      if (isRelay) {
        nodes.push({ type: "relay", item: item, meeting: meeting });
      } else {
        nodes.push({
          type: "question",
          item: item,
          meeting: meeting,
          mine: true,
          text: displayTextForItem(item, meeting),
        });
      }
      if (item.reply) {
        nodes.push({ type: "reply", item: item, meeting: meeting, text: String(item.reply) });
      }
    });
    return nodes;
  }

  function formatTime(iso) {
    if (!iso) return "";
    var date = new Date(iso);
    if (isNaN(date.getTime())) return "";
    var hours = String(date.getHours()).padStart(2, "0");
    var minutes = String(date.getMinutes()).padStart(2, "0");
    return hours + ":" + minutes;
  }

  function escapeHtml(text) {
    return String(text == null ? "" : text)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function clip(text, limit) {
    var value = String(text == null ? "" : text).trim();
    if (value.length <= limit) return value;
    return value.slice(0, Math.max(0, limit - 1)).trim() + "…";
  }

  function pendingPreview(item) {
    var parsed = parseTurnHeader(item.message);
    if (parsed) return clip(parsed.topic + (parsed.body ? " — " + parsed.body : ""), 260);
    return clip(item.message, 260);
  }

  // -------------------------------------------------------------------
  // 데모 모드 — 서버 없이 화면만 확인
  // -------------------------------------------------------------------
  var demo = (function () {
    var now = Date.now();
    function iso(offsetMinutes) {
      return new Date(now - offsetMinutes * 60000).toISOString();
    }
    var meetingId = "mtg_demo1";
    var meeting = {
      id: meetingId,
      topic: "이번 주 도쿄 원정 준비",
      max_turns: 4,
      status: "done",
      created_at: iso(46),
      closed_at: iso(30),
      turns_completed: 4,
      origin_message:
        "이번 주 도쿄 원정 준비 자동 회의를 4턴으로 돌려 줘. 니시탄·루라 예약 시간에 맞춘 동선과 예산을 같이 봐 줘.",
      requested_source: "web",
    };
    var turns = [
      {
        reply:
          "기획: 니시탄 15:00, 루라 13:30을 축으로 잡고 나리타 도착 후 N'EX로 신주쿠에 먼저 들어가는 안을 제안해요. 오전은 여유, 오후는 이동 두 번으로 정리했습니다.",
      },
      {
        reply:
          "실행: 13:30 루라 → 15:00 니시탄은 시부야→신주쿠 이동 12분이라 충분해요. 점심을 12:10으로 당기고 N'EX는 08:44 편으로 잡으면 지연 위험이 줄어요.",
      },
      {
        reply:
          "보완: 예산은 클리닉 2곳 4.2만엔 + 교통 3,200엔 + 식비 2,000엔이면 5만엔 안쪽이에요. 남는 5천엔은 면세 쪽으로 두죠.",
      },
      {
        reply:
          "종료: 위 동선·예산으로 확정을 권해요. 예약 변경은 전날 18시까지 무료라 그때 한 번 더 확인하면 됩니다.",
      },
    ];
    var sources = ["agent-room", "pickle", "agent-room", "pickle"];
    var items = turns.map(function (turn, index) {
      var turnIndex = index + 1;
      return {
        id: "msg_demo" + turnIndex,
        message:
          "[자동 회의 " +
          turnIndex +
          "/4] 이번 주 도쿄 원정 준비\n\n요청: " +
          VOICES[sources[index]].label +
          "로서 답해 주세요.",
        source: sources[index],
        status: "done",
        reply: turn.reply,
        created_at: iso(46 - turnIndex * 4),
        replied_at: iso(45 - turnIndex * 4),
        acked: true,
        meeting_id: meetingId,
        topic: "이번 주 도쿄 원정 준비",
        turn_index: turnIndex,
        max_turns: 4,
        turns_left: 4 - turnIndex,
      };
    });
    items.push({
      id: "msg_demo_wait",
      message: "내일 09:00 시부야 이동 경로를 확정해 주세요. (니시탄 → 루라 순서)",
      source: "pickle",
      status: "pending",
      reply: null,
      created_at: iso(2),
      replied_at: null,
      acked: false,
      meeting_id: null,
      topic: null,
      turn_index: 1,
      max_turns: 1,
      turns_left: 0,
    });

    return {
      items: items,
      meetings: [meeting],
      seq: 100,
    };
  })();

  function demoNow() {
    return new Date().toISOString();
  }

  function sleep(ms) {
    return new Promise(function (resolve) {
      setTimeout(resolve, ms);
    });
  }

  async function demoApi(path, options) {
    var opts = options || {};
    var method = String(opts.method || "GET").toUpperCase();
    await sleep(120);

    if (path.indexOf("/api/agent-chat/feed") === 0) {
      var items = demo.items.slice().sort(function (a, b) {
        return String(a.created_at).localeCompare(String(b.created_at));
      });
      return {
        items: items,
        meetings: demo.meetings.slice(),
        count: items.length,
        pending_count: items.filter(function (item) {
          return item.status === "pending";
        }).length,
        server_time: demoNow(),
      };
    }

    if (path.indexOf("/api/muse-chat/pending") === 0) {
      var pending = demo.items.filter(function (item) {
        return item.status === "pending";
      });
      return { items: pending, count: pending.length };
    }

    if (path.indexOf("/api/muse-chat/ack") === 0) {
      var body = opts.body || {};
      var ids = body.ids || (body.id ? [body.id] : []);
      demo.items.forEach(function (item) {
        if (ids.indexOf(item.id) >= 0) item.acked = true;
      });
      return { ok: true, acked: ids, not_found: [] };
    }

    if (path.indexOf("/api/muse-chat/send") === 0) {
      var payload = opts.body || {};
      var message = String(payload.message || "").trim();
      var turns = Number(payload.meeting_turns || 1);
      demo.seq += 1;
      if (turns >= 2) {
        var meetingId = "mtg_demo" + demo.seq;
        var topic = clip(message.split("\n")[0], 80);
        var newMeeting = {
          id: meetingId,
          topic: topic,
          max_turns: turns,
          status: "active",
          created_at: demoNow(),
          closed_at: null,
          turns_completed: 0,
          origin_message: message,
          requested_source: payload.source || "web",
        };
        var firstItem = {
          id: "msg_demo" + demo.seq,
          message: "[자동 회의 1/" + turns + "] " + topic,
          source: "agent-room",
          status: "pending",
          reply: null,
          created_at: newMeeting.created_at,
          replied_at: null,
          acked: false,
          meeting_id: meetingId,
          topic: topic,
          turn_index: 1,
          max_turns: turns,
          turns_left: turns - 1,
        };
        demo.meetings.push(newMeeting);
        demo.items.push(firstItem);
        return { ok: true, mode: "meeting", item: firstItem, meeting: newMeeting };
      }
      var singleItem = {
        id: "msg_demo" + demo.seq,
        message: message,
        source: payload.source || "agent-room",
        status: "pending",
        reply: null,
        created_at: demoNow(),
        replied_at: null,
        acked: false,
        meeting_id: null,
        topic: null,
        turn_index: 1,
        max_turns: 1,
        turns_left: 0,
      };
      demo.items.push(singleItem);
      return { ok: true, mode: "single", item: singleItem, meeting: null };
    }

    return { ok: true };
  }

  // -------------------------------------------------------------------
  // 앱
  // -------------------------------------------------------------------
  var App = {
    state: {
      session: storage.get(KEYS.session),
      email: storage.get(KEYS.email),
      tab: "instructions",
      target: "agent-room",
      mode: storage.get(KEYS.mode) === "meeting" ? "meeting" : "single",
      turns: clampTurns(storage.get(KEYS.turns) || DEFAULT_TURNS),
      items: [],
      meetings: [],
      pendingCount: 0,
      lastSyncLabel: "",
      ackedIds: {},
      collapsed: false,
      pollTimer: null,
      feedTimer: null,
      sending: false,
      toastTimer: null,
      bound: false,
      googleLoading: false,
    },
    el: {},

    init: function () {
      var self = this;
      [
        "login-screen",
        "login-message",
        "gsi-button",
        "app-screen",
        "user-chip",
        "logout-button",
        "pending-list",
        "poll-stamp",
        "instruction-input",
        "instruction-send",
        "instruction-status",
        "target-row",
        "chat-log",
        "chat-input",
        "chat-send",
        "chat-status",
        "compose-hint",
        "turn-pills",
        "tidy-button",
        "restore-button",
        "tidy-note",
        "toast",
        "config-banner",
      ].forEach(function (id) {
        self.el[id] = document.getElementById(id);
      });

      this.bindEvents();
      this.applyModeUI();
      this.applyTargetUI();

      if (DEMO) {
        this.showConfigBanner("데모 모드예요 — 실제 서버에 보내지 않고 화면만 보여 줍니다. (config.js의 DEMO_MODE를 false로 두면 실제 연결)");
        this.enterApp({ email: "demo@ai-office.local" });
        return;
      }

      if (!BASE || !CLIENT_ID) {
        this.showConfigBanner(
          "설정이 비어 있어요. config.js의 " +
            (!BASE ? "RELAY_BASE_URL" : "") +
            (!BASE && !CLIENT_ID ? ", " : "") +
            (!CLIENT_ID ? "GOOGLE_CLIENT_ID" : "") +
            "를 채운 뒤 다시 열어 주세요."
        );
        this.showLogin("config.js 설정을 먼저 채워 주세요.");
        return;
      }

      if (this.state.session) {
        this.enterApp({ email: this.state.email });
      } else {
        this.showLogin("");
        this.mountGoogleButton();
      }
    },

    // -- 로그인 ------------------------------------------------------
    mountGoogleButton: function () {
      var self = this;
      if (!CLIENT_ID) return;
      if (window.google && window.google.accounts) {
        this.initGoogle();
        return;
      }
      if (this.state.googleLoading) return;
      this.state.googleLoading = true;
      var script = document.createElement("script");
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      script.defer = true;
      script.onload = function () {
        self.state.googleLoading = false;
        self.initGoogle();
      };
      script.onerror = function () {
        self.state.googleLoading = false;
        self.showLogin("구글 로그인 스크립트를 불러오지 못했어요. 네트워크를 확인해 주세요.");
      };
      document.head.appendChild(script);
    },

    initGoogle: function () {
      var self = this;
      if (!window.google || !window.google.accounts) {
        this.showLogin("구글 로그인 스크립트를 불러오지 못했어요. 네트워크를 확인해 주세요.");
        return;
      }
      window.google.accounts.id.initialize({
        client_id: CLIENT_ID,
        callback: function (response) {
          self.exchangeGoogleCredential(response.credential);
        },
        auto_select: false,
        cancel_on_tap_outside: true,
      });
      window.google.accounts.id.renderButton(this.el["gsi-button"], {
        theme: "outline",
        size: "large",
        shape: "pill",
        text: "signin_with",
        locale: "ko",
        width: 280,
      });
    },

    exchangeGoogleCredential: function (credential) {
      var self = this;
      if (!credential) {
        this.showLogin("구글 로그인 응답이 비어 있어요. 다시 시도해 주세요.");
        return;
      }
      this.showLogin("로그인하는 중…");
      fetch(BASE + "/api/auth/google", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ id_token: credential }),
      })
        .then(function (response) {
          return response.json().then(function (data) {
            return { ok: response.ok, status: response.status, data: data };
          });
        })
        .then(function (result) {
          if (!result.ok) {
            var detail = (result.data && result.data.detail) || {};
            var message =
              detail.error === "email_not_allowed"
                ? "허용된 계정이 아니에요. ALLOWED_EMAILS에 등록된 계정으로 로그인해 주세요."
                : detail.error === "google_login_not_configured"
                ? "서버에 GOOGLE_CLIENT_ID가 설정되지 않았어요."
                : "로그인에 실패했어요. (" + (detail.error || result.status) + ")";
            self.showLogin(message);
            return;
          }
          storage.set(KEYS.session, result.data.session_token);
          storage.set(KEYS.email, result.data.email || "");
          self.state.session = result.data.session_token;
          self.state.email = result.data.email || "";
          self.showLogin("");
          self.enterApp({ email: self.state.email });
        })
        .catch(function () {
          self.showLogin("서버에 닿지 못했어요. 잠시 뒤 다시 시도해 주세요. (무료 서버는 첫 요청에 시간이 걸려요)");
        });
    },

    logout: function (message) {
      storage.remove(KEYS.session);
      storage.remove(KEYS.email);
      this.state.session = "";
      this.state.email = "";
      this.stopPolling();
      this.el["app-screen"].hidden = true;
      this.el["login-screen"].hidden = false;
      this.showLogin(message || "");
      if (!DEMO) this.mountGoogleButton();
      if (typeof window !== "undefined" && window.google && window.google.accounts) {
        try {
          window.google.accounts.id.disableAutoSelect();
        } catch (error) {
          /* noop */
        }
      }
    },

    showLogin: function (message) {
      this.el["login-screen"].hidden = false;
      this.el["app-screen"].hidden = true;
      this.el["login-message"].textContent = message || "";
    },

    showConfigBanner: function (text) {
      this.el["config-banner"].textContent = text;
      this.el["config-banner"].hidden = false;
    },

    enterApp: function (user) {
      this.el["login-screen"].hidden = true;
      this.el["app-screen"].hidden = false;
      this.el["user-chip"].textContent = user && user.email ? user.email : "";
      this.switchTab("instructions");
      this.applyModeUI();
      this.startPolling();
    },

    // -- 이벤트 ------------------------------------------------------
    bindEvents: function () {
      var self = this;
      if (this.state.bound) return;
      this.state.bound = true;

      document.querySelectorAll(".tab").forEach(function (button) {
        button.addEventListener("click", function () {
          self.switchTab(button.getAttribute("data-tab"));
        });
      });

      this.el["target-row"].addEventListener("click", function (event) {
        var button = event.target.closest("[data-target]");
        if (!button) return;
        self.state.target = button.getAttribute("data-target");
        self.applyTargetUI();
        self.applyModeUI();
      });

      document.querySelectorAll(".mode-btn").forEach(function (button) {
        button.addEventListener("click", function () {
          self.setMode(button.getAttribute("data-mode"));
        });
      });

      this.el["turn-pills"].addEventListener("click", function (event) {
        var button = event.target.closest("[data-turns]");
        if (!button) return;
        self.setTurns(button.getAttribute("data-turns"));
      });

      this.el["instruction-send"].addEventListener("click", function () {
        self.sendInstruction();
      });
      this.el["chat-send"].addEventListener("click", function () {
        self.sendChat();
      });

      this.el["instruction-input"].addEventListener("keydown", function (event) {
        if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
          event.preventDefault();
          self.sendInstruction();
        }
      });
      this.el["chat-input"].addEventListener("keydown", function (event) {
        if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
          event.preventDefault();
          self.sendChat();
        }
      });

      this.el["tidy-button"].addEventListener("click", function () {
        self.state.collapsed = true;
        self.el["restore-button"].hidden = false;
        self.el["tidy-note"].hidden = false;
        self.el["tidy-note"].textContent = "화면에서만 접었어요 — 서버 기록은 그대로예요.";
        self.renderConversation();
      });
      this.el["restore-button"].addEventListener("click", function () {
        self.state.collapsed = false;
        self.el["restore-button"].hidden = true;
        self.el["tidy-note"].hidden = true;
        self.renderConversation();
      });

      this.el["logout-button"].addEventListener("click", function () {
        self.logout("");
      });

      document.addEventListener("visibilitychange", function () {
        if (document.hidden) {
          self.stopPolling();
        } else if (!self.el["app-screen"].hidden) {
          self.startPolling();
        }
      });
    },

    switchTab: function (tab) {
      var next = tab === "chat" ? "chat" : "instructions";
      this.state.tab = next;
      document.querySelectorAll(".tab").forEach(function (button) {
        var active = button.getAttribute("data-tab") === next;
        button.classList.toggle("is-active", active);
        button.setAttribute("aria-selected", active ? "true" : "false");
      });
      document.getElementById("panel-instructions").hidden = next !== "instructions";
      document.getElementById("panel-chat").hidden = next !== "chat";
      if (next === "chat") this.pollFeed();
    },

    applyTargetUI: function () {
      var target = this.state.target;
      this.el["target-row"].querySelectorAll("[data-target]").forEach(function (button) {
        button.classList.toggle("is-active", button.getAttribute("data-target") === target);
      });
      this.el["instruction-status"].textContent = TARGET_LABELS[target] + "에게 한 번만 물어봐요.";
    },

    setMode: function (mode) {
      this.state.mode = mode === "meeting" ? "meeting" : "single";
      storage.set(KEYS.mode, this.state.mode);
      this.applyModeUI();
    },

    setTurns: function (turns) {
      this.state.turns = clampTurns(turns);
      storage.set(KEYS.turns, this.state.turns);
      this.applyModeUI();
    },

    applyModeUI: function () {
      var mode = this.state.mode;
      var turns = this.state.turns;
      document.querySelectorAll(".mode-btn").forEach(function (button) {
        button.classList.toggle("is-active", button.getAttribute("data-mode") === mode);
      });
      this.el["turn-pills"].hidden = mode !== "meeting";
      this.el["turn-pills"].querySelectorAll("[data-turns]").forEach(function (button) {
        button.classList.toggle("is-active", Number(button.getAttribute("data-turns")) === turns);
      });
      this.el["chat-input"].placeholder = composePlaceholder(mode, turns);
      this.el["compose-hint"].textContent = composeHint(mode, turns, TARGET_LABELS[this.state.target]);
    },

    // -- 전송 --------------------------------------------------------
    sendInstruction: function () {
      var message = this.el["instruction-input"].value;
      return this.send({
        payload: buildSendPayload({ mode: "single", target: this.state.target, message: message }),
        input: this.el["instruction-input"],
        statusEl: this.el["instruction-status"],
        button: this.el["instruction-send"],
      });
    },

    sendChat: function () {
      var message = this.el["chat-input"].value;
      return this.send({
        payload: buildSendPayload({ mode: this.state.mode, turns: this.state.turns, target: this.state.target, message: message }),
        input: this.el["chat-input"],
        statusEl: null,
        button: this.el["chat-send"],
        switchToChat: true,
      });
    },

    send: function (options) {
      var self = this;
      var payload = options.payload || {};
      if (!payload.message) {
        this.toast("보낼 내용을 적어 주세요.");
        if (options.input) options.input.focus();
        return Promise.resolve(false);
      }
      if (this.state.sending) return Promise.resolve(false);
      this.state.sending = true;
      if (options.button) options.button.disabled = true;
      if (options.statusEl) options.statusEl.textContent = "보내는 중…";

      return api("/api/muse-chat/send", { method: "POST", body: payload })
        .then(function (data) {
          if (options.input) options.input.value = "";
          if (options.statusEl) {
            options.statusEl.textContent =
              data && data.mode === "meeting" ? "회의를 시작했어요." : "보냈어요. 답변이 오면 여기에 떠요.";
          }
          self.toast(
            data && data.mode === "meeting" ? "🤝 " + payload.meeting_turns + "턴 회의를 시작했어요" : "💬 질문을 보냈어요"
          );
          if (options.switchToChat) self.switchTab("chat");
          return Promise.all([self.pollFeed(), self.pollInstructions(true)]);
        })
        .catch(function (error) {
          if (options.statusEl) options.statusEl.textContent = "보내지 못했어요.";
          self.handleError(error, options.statusEl);
          return false;
        })
        .finally(function () {
          self.state.sending = false;
          if (options.button) options.button.disabled = false;
        });
    },

    // -- 폴링 --------------------------------------------------------
    startPolling: function () {
      var self = this;
      this.stopPolling();
      this.pollInstructions(false);
      this.pollFeed();
      this.state.pollTimer = setInterval(function () {
        if (!document.hidden) self.pollInstructions(false);
      }, POLL_INSTRUCTIONS_MS);
      this.state.feedTimer = setInterval(function () {
        if (!document.hidden) self.pollFeed();
      }, POLL_FEED_MS);
    },

    stopPolling: function () {
      if (this.state.pollTimer) clearInterval(this.state.pollTimer);
      if (this.state.feedTimer) clearInterval(this.state.feedTimer);
      this.state.pollTimer = null;
      this.state.feedTimer = null;
    },

    pollInstructions: function (quiet) {
      var self = this;
      return api("/api/muse-chat/pending?limit=20")
        .then(function (data) {
          var items = (data && data.items) || [];
          self.renderPending(items);
          var stamp = new Date();
          self.el["poll-stamp"].textContent =
            "25초마다 확인 · 화면에 뜨면 바로 확인 처리 (" +
            String(stamp.getHours()).padStart(2, "0") +
            ":" +
            String(stamp.getMinutes()).padStart(2, "0") +
            ")";
          return self.ackVisible(items);
        })
        .catch(function (error) {
          if (!quiet) self.handleError(error, null);
        });
    },

    ackVisible: function (items) {
      var self = this;
      var fresh = items
        .filter(function (item) {
          return !item.acked && !self.state.ackedIds[item.id];
        })
        .map(function (item) {
          return item.id;
        });
      if (!fresh.length) return Promise.resolve();
      fresh.forEach(function (id) {
        self.state.ackedIds[id] = true;
      });
      return api("/api/muse-chat/ack", { method: "POST", body: { ids: fresh } })
        .then(function () {
          self.renderPending(
            items.map(function (item) {
              if (fresh.indexOf(item.id) >= 0) {
                var copy = Object.assign({}, item);
                copy.acked = true;
                return copy;
              }
              return item;
            })
          );
        })
        .catch(function () {
          /* ack 실패는 다음 폴링에서 다시 시도된다 */
        });
    },

    pollFeed: function () {
      var self = this;
      return api("/api/agent-chat/feed?limit=200")
        .then(function (data) {
          self.state.items = (data && data.items) || [];
          self.state.meetings = (data && data.meetings) || [];
          self.state.pendingCount = (data && data.pending_count) || 0;
          self.state.lastSyncLabel = formatTime((data && data.server_time) || new Date().toISOString());
          self.el["chat-status"].textContent = statusLine(self.state.pendingCount, self.state.lastSyncLabel);
          self.renderConversation();
        })
        .catch(function (error) {
          self.el["chat-status"].textContent = "연결을 기다리는 중… (무료 서버는 첫 응답에 최대 50초)";
          self.handleError(error, null, true);
        });
    },

    // -- 렌더 --------------------------------------------------------
    renderPending: function (items) {
      var list = this.el["pending-list"];
      if (!items || !items.length) {
        list.innerHTML = '<li class="empty">아직 받은 지시가 없어요.</li>';
        return;
      }
      var html = items
        .slice()
        .reverse()
        .map(function (item) {
          var voice = voiceOf(item.source);
          var badge = item.meeting_id ? '<span class="turn-badge">' + escapeHtml(turnBadge(item)) + "</span>" : "";
          return (
            '<li class="pending-item">' +
            '<div class="pending-head">' +
            '<span class="src-badge ' +
            voice.key +
            '">' +
            escapeHtml(voice.label) +
            "</span>" +
            badge +
            '<span class="time">' +
            escapeHtml(formatTime(item.created_at)) +
            "</span>" +
            "</div>" +
            '<p class="pending-text">' +
            escapeHtml(pendingPreview(item)) +
            "</p>" +
            '<div class="pending-foot"><span class="acked ' +
            (item.acked ? "on" : "") +
            '">' +
            (item.acked ? "확인함" : "확인 중…") +
            "</span></div>" +
            "</li>"
          );
        })
        .join("");
      list.innerHTML = html;
    },

    renderConversation: function () {
      var log = this.el["chat-log"];
      var nodes = mergeConversation(this.state.items, this.state.meetings);
      if (!nodes.length) {
        log.innerHTML = '<p class="empty">아직 대화가 없어요. 아래에서 첫 지시를 보내 보세요.</p>';
        return;
      }
      var atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 90;
      var limit = this.state.collapsed ? 6 : nodes.length;
      var hidden = nodes.length - limit;
      var html = [];
      if (hidden > 0) {
        html.push('<div class="collapsed-note">위 대화 ' + hidden + "개는 접었어요 · '되돌리기'로 펼치기</div>");
      }
      var self = this;
      nodes.slice(-limit).forEach(function (node) {
        html.push(self.renderNode(node));
      });
      log.innerHTML = html.join("");
      if (atBottom) log.scrollTop = log.scrollHeight;
    },

    renderNode: function (node) {
      var item = node.item;
      var time = formatTime(node.type === "reply" ? item.replied_at || item.created_at : item.created_at);
      if (node.type === "relay") {
        return '<div class="relay-badge">' + escapeHtml(relayBadge(item)) + "</div>";
      }
      if (node.type === "question") {
        var metaBits = [];
        if (item.meeting_id) metaBits.push(turnBadge(item));
        metaBits.push(time);
        if (item.status === "pending") metaBits.push('<span class="waiting">답변 대기</span>');
        return (
          '<div class="msg right">' +
          '<div class="msg-body">' +
          '<div class="bubble me">' +
          escapeHtml(node.text) +
          "</div>" +
          '<div class="msg-meta">' +
          metaBits.filter(Boolean).map(escapeHtml).join(" · ") +
          "</div>" +
          "</div>" +
          "</div>"
        );
      }
      var voice = voiceOf(item.source);
      var badge = item.meeting_id ? '<span class="turn-badge">' + escapeHtml(turnBadge(item)) + "</span>" : "";
      return (
        '<div class="msg left ' +
        voice.key +
        '">' +
        '<span class="avatar ' +
        voice.key +
        '" aria-hidden="true">' +
        voice.avatar +
        "</span>" +
        '<div class="msg-body">' +
        '<div class="msg-name ' +
        voice.key +
        '">' +
        escapeHtml(voice.label) +
        badge +
        "</div>" +
        '<div class="bubble ' +
        voice.key +
        '">' +
        escapeHtml(node.text) +
        "</div>" +
        '<div class="msg-meta">' +
        escapeHtml(time) +
        "</div>" +
        "</div>" +
        "</div>"
      );
    },

    // -- 오류/토스트 -------------------------------------------------
    handleError: function (error, statusEl, quiet) {
      if (!error) return;
      if (error.status === 401) {
        this.logout("세션이 만료됐어요. 다시 로그인해 주세요.");
        return;
      }
      if (error.status === 429) {
        var wait = (error.data && error.data.detail && error.data.detail.retry_after) || 60;
        this.toast("요청이 너무 많아요. " + wait + "초 뒤에 다시 시도해 주세요.");
        return;
      }
      if (statusEl) statusEl.textContent = "연결 오류: " + (error.message || "알 수 없는 오류");
      if (!quiet) this.toast(error.message || "연결에 실패했어요.");
    },

    toast: function (message) {
      var el = this.el["toast"];
      el.textContent = message;
      el.hidden = false;
      if (this.state.toastTimer) clearTimeout(this.state.toastTimer);
      var self = this;
      this.state.toastTimer = setTimeout(function () {
        el.hidden = true;
      }, 2600);
      void self;
    },
  };

  // -------------------------------------------------------------------
  // API 호출
  // -------------------------------------------------------------------
  function ApiError(status, message, data) {
    this.name = "ApiError";
    this.status = status;
    this.message = message;
    this.data = data || null;
  }
  ApiError.prototype = Object.create(Error.prototype);
  ApiError.prototype.constructor = ApiError;

  async function api(path, options) {
    var opts = options || {};
    var method = String(opts.method || "GET").toUpperCase();
    if (DEMO) return demoApi(path, opts);
    if (!BASE) throw new ApiError(0, "RELAY_BASE_URL이 비어 있어요. config.js를 확인해 주세요.");

    var headers = { Accept: "application/json" };
    var body;
    if (opts.body !== undefined) {
      headers["Content-Type"] = "application/json";
      body = JSON.stringify(opts.body);
    }
    if (opts.auth !== false && App.state.session) {
      headers.Authorization = "Bearer " + App.state.session;
    }

    var response;
    try {
      response = await fetch(BASE + path, { method: method, headers: headers, body: body });
    } catch (networkError) {
      throw new ApiError(0, "서버에 닿지 못했어요. 잠시 뒤 다시 시도해 주세요.");
    }

    var data = null;
    try {
      data = await response.json();
    } catch (jsonError) {
      data = null;
    }

    if (response.status === 401) {
      throw new ApiError(401, "세션이 만료됐어요.", data);
    }
    if (!response.ok) {
      var detail = data && data.detail;
      var message =
        typeof detail === "string"
          ? detail
          : (detail && (detail.hint || detail.error)) || "요청이 실패했어요 (HTTP " + response.status + ")";
      throw new ApiError(response.status, message, data);
    }
    return data;
  }

  // -------------------------------------------------------------------
  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", function () {
        App.init();
      });
    } else {
      App.init();
    }
  }

  // 화면 동작과 무관한 순수 함수들 — tests/helpers.test.html이 이걸로 검사한다.
  var TESTABLE = {
    parseTurnHeader: parseTurnHeader,
    stripTurnHeader: stripTurnHeader,
    voiceOf: voiceOf,
    turnBadge: turnBadge,
    relayBadge: relayBadge,
    displayTextForItem: displayTextForItem,
    clampTurns: clampTurns,
    buildSendPayload: buildSendPayload,
    composeHint: composeHint,
    composePlaceholder: composePlaceholder,
    statusLine: statusLine,
    mergeConversation: mergeConversation,
    formatTime: formatTime,
    pendingPreview: pendingPreview,
    escapeHtml: escapeHtml,
    clip: clip,
  };

  if (typeof window !== "undefined") {
    window.__aiOfficeHelpers = TESTABLE;
  }
  if (typeof module !== "undefined" && module.exports) {
    module.exports = TESTABLE;
  }
})();
