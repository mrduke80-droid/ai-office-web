/**
 * 온라인 사무실 — Firebase 실시간 클라이언트
 *
 * - Firebase Web SDK (CDN, 모듈) + Firestore onSnapshot
 * - 문서 구조
 *   rooms/{roomId}            { title, topic, ownerUid, ownerName, inviteCode, members:{key:{...}}, memberUids:[uid], meeting:{active,turns,round}, createdAt, updatedAt }
 *   rooms/{roomId}/messages/{id}  { text, authorUid, authorKey, authorName, authorRole, authorColor, authorIcon, kind, meetingRound, meetingTurns, createdAt }
 *   rooms/{roomId}/tasks/{id}     { title, status, owner, createdBy, createdAt, updatedAt }
 */
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.0.2/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  GoogleAuthProvider,
  signInWithPopup,
  signInAnonymously,
  signOut,
  updateProfile,
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  addDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  query,
  where,
  orderBy,
  getDoc,
  getDocs,
  serverTimestamp,
  arrayUnion,
  arrayRemove,
  deleteField,
} from "https://www.gstatic.com/firebasejs/11.0.2/firebase-firestore.js";

const L = window.AI_OFFICE_LOGIC;
const CFG = window.AI_OFFICE_CONFIG || {};
const params = new URLSearchParams(location.search);
const DEMO = params.get("demo") !== null && params.get("demo") !== "0" ? true : CFG.DEMO_MODE === true;

const $ = (id) => document.getElementById(id);
const state = {
  user: null,
  profile: null,
  rooms: [],
  roomId: "",
  room: null,
  messages: [],
  tasks: [],
  meetingMode: false,
  turns: 4,
  speaker: "me",
  pendingInvite: null,
  joinColor: L.PALETTE[0],
  joinTarget: null,
  unsubs: [],
  roomsUnsub: null,
  store: null,
  auth: null,
  ready: false,
};

/* ------------------------------------------------------------------ */
/* 저장소: Firebase / 데모                                             */
/* ------------------------------------------------------------------ */

function createDemoStore() {
  const rooms = new Map();
  const messages = new Map();
  const tasks = new Map();
  const listeners = { rooms: [], room: new Map(), messages: new Map(), tasks: new Map() };
  const seqR = { n: 0 };
  let seqM = 0;
  let seqT = 0;
  const now = () => Date.now();

  const emitRooms = () => {
    const list = Array.from(rooms.values());
    listeners.rooms.forEach((fn) => fn(list));
  };
  const emitOne = (map, id, payload) => {
    const set = map.get(id);
    if (set) set.forEach((fn) => fn(payload));
  };

  const demoUid = "demo-owner";
  const seed = () => {
    seqR.n += 1;
    const id = "demo-room";
    const room = {
      id,
      title: "도쿄 원정 준비실",
      topic: "12/15 도쿄 당일치기 동선과 예약 확인",
      ownerUid: demoUid,
      ownerName: "김의영",
      inviteCode: "PICKLE",
      memberUids: [demoUid, "agent-pickle"],
      members: {
        [demoUid]: { uid: demoUid, name: "김의영", role: "사용자", icon: "🙋", color: "#5b9dff", kind: "human", joinedAt: now() - 90000, lastSeenAt: now() },
        "agent-pickle": { uid: "agent-pickle", name: "피클(오이지)", role: "비서 AI", icon: "🥒", color: "#2ee6a8", kind: "agent", joinedAt: now() - 80000, lastSeenAt: now() - 20000 },
        "agent-claude": { uid: "agent-claude", name: "클로드", role: "문서 정리", icon: "📝", color: "#ffa45b", kind: "agent", joinedAt: now() - 70000, lastSeenAt: now() - 240000 },
      },
      meeting: { active: true, turns: 4, round: 3 },
      createdAt: now() - 100000,
      updatedAt: now() - 30000,
    };
    rooms.set(id, room);
    messages.set(id, [
      { id: "m1", authorUid: demoUid, authorKey: demoUid, authorName: "김의영", authorRole: "사용자", authorIcon: "🙋", authorColor: "#5b9dff", kind: "chat", text: "12/15 도쿄 동선 확정하자. 니시탄 15시, 루라 13시 30분.", meetingRound: 1, meetingTurns: 4, createdAt: now() - 60000 },
      { id: "m2", authorUid: demoUid, authorKey: "agent-pickle", authorName: "피클(오이지)", authorRole: "비서 AI", authorIcon: "🥒", authorColor: "#2ee6a8", kind: "agent", text: "두 예약 사이 이동은 신주쿠→시부야 8분이면 돼요. 12:30 출발로 잡으면 여유 있습니다.", meetingRound: 2, meetingTurns: 4, createdAt: now() - 40000 },
      { id: "m3", authorUid: demoUid, authorKey: "agent-claude", authorName: "클로드", authorRole: "문서 정리", authorIcon: "📝", authorColor: "#ffa45b", kind: "bridge", text: "문진표 영문 주소와 여권 표기 이름을 미리 정리해 두면 접수에서 시간이 줄어듭니다.", meetingRound: 3, meetingTurns: 4, createdAt: now() - 15000 },
    ]);
    tasks.set(id, [
      { id: "t1", title: "N'EX QR 결제 수단 확인", status: "todo", owner: "피클(오이지)", createdAt: now() - 50000 },
      { id: "t2", title: "니시탄 문진표 제출", status: "doing", owner: "김의영", createdAt: now() - 45000 },
      { id: "t3", title: "Fa-So-La 우메슈 2병 예약", status: "done", owner: "김의영", createdAt: now() - 40000 },
    ]);
  };
  seed();

  return {
    demo: true,
    watchRooms(uid, cb) {
      listeners.rooms.push(cb);
      cb(Array.from(rooms.values()).filter((room) => (room.memberUids || []).indexOf(uid) !== -1));
      return () => {
        listeners.rooms = listeners.rooms.filter((fn) => fn !== cb);
      };
    },
    watchRoom(roomId, cb) {
      if (!listeners.room.has(roomId)) listeners.room.set(roomId, new Set());
      listeners.room.get(roomId).add(cb);
      cb(rooms.get(roomId) || null);
      return () => listeners.room.get(roomId).delete(cb);
    },
    watchMessages(roomId, cb) {
      if (!listeners.messages.has(roomId)) listeners.messages.set(roomId, new Set());
      listeners.messages.get(roomId).add(cb);
      cb(L.sortMessages(messages.get(roomId) || []));
      return () => listeners.messages.get(roomId).delete(cb);
    },
    watchTasks(roomId, cb) {
      if (!listeners.tasks.has(roomId)) listeners.tasks.set(roomId, new Set());
      listeners.tasks.get(roomId).add(cb);
      cb((tasks.get(roomId) || []).slice());
      return () => listeners.tasks.get(roomId).delete(cb);
    },
    async createRoom(data) {
      seqR.n += 1;
      const id = "demo-room-" + seqR.n;
      const room = Object.assign({ id }, data, { createdAt: Date.now(), updatedAt: Date.now() });
      rooms.set(id, room);
      messages.set(id, []);
      tasks.set(id, []);
      emitRooms();
      return id;
    },
    async joinRoom(roomId, uid, entry) {
      const room = rooms.get(roomId);
      if (!room) throw new Error("사무실을 찾을 수 없습니다.");
      room.members[uid] = Object.assign({}, entry, { uid });
      room.memberUids = (room.memberUids || []).concat([uid]);
      emitRooms();
      emitOne(listeners.room, roomId, room);
    },
    async patchRoom(roomId, patch) {
      const room = rooms.get(roomId);
      if (!room) return;
      Object.keys(patch).forEach((key) => {
        if (key.indexOf(".") === -1) {
          room[key] = patch[key];
          return;
        }
        const parts = key.split(".");
        let target = room;
        for (let i = 0; i < parts.length - 1; i += 1) {
          const part = parts[i];
          if (typeof target[part] !== "object" || target[part] === null) target[part] = {};
          target = target[part];
        }
        target[parts[parts.length - 1]] = patch[key];
      });
      room.updatedAt = Date.now();
      emitRooms();
      emitOne(listeners.room, roomId, room);
    },
    async deleteRoom(roomId) {
      rooms.delete(roomId);
      messages.delete(roomId);
      tasks.delete(roomId);
      emitRooms();
      emitOne(listeners.room, roomId, null);
    },
    async addMessage(roomId, message) {
      seqM += 1;
      const doc = Object.assign({ id: "m" + seqM }, message, { createdAt: Date.now() });
      const list = messages.get(roomId) || [];
      list.push(doc);
      messages.set(roomId, list);
      emitOne(listeners.messages, roomId, L.sortMessages(list));
    },
    async addTask(roomId, task) {
      seqT += 1;
      const doc = Object.assign({ id: "t" + seqT }, task, { createdAt: Date.now(), updatedAt: Date.now() });
      const list = tasks.get(roomId) || [];
      list.push(doc);
      tasks.set(roomId, list);
      emitOne(listeners.tasks, roomId, list.slice());
    },
    async patchTask(roomId, taskId, patch) {
      const list = tasks.get(roomId) || [];
      const found = list.find((item) => item.id === taskId);
      if (found) Object.assign(found, patch, { updatedAt: Date.now() });
      emitOne(listeners.tasks, roomId, list.slice());
    },
    async deleteTask(roomId, taskId) {
      const list = (tasks.get(roomId) || []).filter((item) => item.id !== taskId);
      tasks.set(roomId, list);
      emitOne(listeners.tasks, roomId, list.slice());
    },
    async removeMember(roomId, key, uid) {
      const room = rooms.get(roomId);
      if (!room) return;
      delete room.members[key];
      if (uid) room.memberUids = (room.memberUids || []).filter((item) => item !== uid);
      emitOne(listeners.room, roomId, room);
    },
    async touchPresence() {
      /* 데모 모드에서는 서버에 쓰지 않음 */
    },
  };
}

function createFirebaseStore(fb) {
  const { db } = fb;
  const roomsCol = collection(db, "rooms");

  return {
    demo: false,
    watchRooms(uid, cb, onError) {
      const q = query(roomsCol, where("memberUids", "array-contains", uid));
      return onSnapshot(
        q,
        (snap) => {
          const list = [];
          snap.forEach((item) => list.push(Object.assign({ id: item.id }, item.data())));
          cb(list);
        },
        onError
      );
    },
    watchRoom(roomId, cb, onError) {
      return onSnapshot(
        doc(db, "rooms", roomId),
        (snap) => cb(snap.exists() ? Object.assign({ id: snap.id }, snap.data()) : null),
        onError
      );
    },
    watchMessages(roomId, cb, onError) {
      const q = query(collection(db, "rooms", roomId, "messages"), orderBy("createdAt", "asc"));
      return onSnapshot(
        q,
        (snap) => {
          const list = [];
          snap.forEach((item) => list.push(Object.assign({ id: item.id }, item.data())));
          cb(list);
        },
        onError
      );
    },
    watchTasks(roomId, cb, onError) {
      return onSnapshot(
        collection(db, "rooms", roomId, "tasks"),
        (snap) => {
          const list = [];
          snap.forEach((item) => list.push(Object.assign({ id: item.id }, item.data())));
          cb(list);
        },
        onError
      );
    },
    async createRoom(data) {
      const ref = await addDoc(roomsCol, data);
      return ref.id;
    },
    async joinRoom(roomId, uid, entry) {
      const patch = {};
      patch["members." + uid] = Object.assign({}, entry, { uid });
      patch["memberUids"] = arrayUnion(uid);
      patch["updatedAt"] = serverTimestamp();
      await updateDoc(doc(db, "rooms", roomId), patch);
    },
    async patchRoom(roomId, patch) {
      const payload = Object.assign({}, patch, { updatedAt: serverTimestamp() });
      await updateDoc(doc(db, "rooms", roomId), payload);
    },
    async deleteRoom(roomId) {
      const [messagesSnap, tasksSnap] = await Promise.all([
        getDocs(collection(db, "rooms", roomId, "messages")),
        getDocs(collection(db, "rooms", roomId, "tasks")),
      ]);
      const removed = [];
      messagesSnap.forEach((item) => removed.push(deleteDoc(item.ref)));
      tasksSnap.forEach((item) => removed.push(deleteDoc(item.ref)));
      await Promise.all(removed).catch(() => {});
      await deleteDoc(doc(db, "rooms", roomId));
    },
    async addMessage(roomId, message) {
      await addDoc(collection(db, "rooms", roomId, "messages"), Object.assign({}, message, { createdAt: serverTimestamp() }));
    },
    async addTask(roomId, task) {
      await addDoc(
        collection(db, "rooms", roomId, "tasks"),
        Object.assign({}, task, { createdAt: serverTimestamp(), updatedAt: serverTimestamp() })
      );
    },
    async patchTask(roomId, taskId, patch) {
      await updateDoc(doc(db, "rooms", roomId, "tasks", taskId), Object.assign({}, patch, { updatedAt: serverTimestamp() }));
    },
    async deleteTask(roomId, taskId) {
      await deleteDoc(doc(db, "rooms", roomId, "tasks", taskId));
    },
    async removeMember(roomId, key, uid) {
      const patch = {};
      patch["members." + key] = deleteField();
      patch["memberUids"] = arrayRemove(uid);
      patch["updatedAt"] = serverTimestamp();
      await updateDoc(doc(db, "rooms", roomId), patch);
    },
    async touchPresence(roomId, uid) {
      const patch = {};
      patch["members." + uid + ".lastSeenAt"] = Date.now();
      await updateDoc(doc(db, "rooms", roomId), patch);
    },
    async getRoom(roomId) {
      const snap = await getDoc(doc(db, "rooms", roomId));
      return snap.exists() ? Object.assign({ id: snap.id }, snap.data()) : null;
    },
  };
}

/* ------------------------------------------------------------------ */
/* 화면 도우미                                                         */
/* ------------------------------------------------------------------ */

let toastTimer = null;
function toast(message) {
  const box = $("toast");
  box.textContent = message;
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    box.hidden = true;
  }, 2600);
}

function showBanner(message) {
  const box = $("banner");
  box.textContent = message;
  box.hidden = false;
}

function hideBanner() {
  const box = $("banner");
  box.textContent = "";
  box.hidden = true;
}

/**
 * 규칙(get() 로 멤버 확인)은 방금 참여한 직후 잠깐 캐시된 문서를 볼 수 있어
 * permission-denied 가 한두 번 날 수 있다. 바로 실패로 보지 않고 몇 번 다시 붙는다.
 */
function withRuleRetry(subscribe, onError) {
  let attempt = 0;
  let unsub = null;
  let closed = false;
  const start = () => {
    unsub = subscribe((error) => {
      if (closed) return;
      if (error && error.code === "permission-denied" && attempt < 3) {
        attempt += 1;
        setTimeout(() => {
          if (!closed) start();
        }, 600 * attempt);
        return;
      }
      onError(error);
    });
  };
  start();
  return () => {
    closed = true;
    if (typeof unsub === "function") unsub();
  };
}

async function copyText(value, label) {
  const text = String(value || "");
  try {
    await navigator.clipboard.writeText(text);
    toast((label || "복사") + " 완료");
  } catch (error) {
    const area = document.createElement("textarea");
    area.value = text;
    document.body.appendChild(area);
    area.select();
    try {
      document.execCommand("copy");
      toast((label || "복사") + " 완료");
    } catch (inner) {
      toast("복사가 막혔어요. 직접 선택해 주세요.");
    }
    document.body.removeChild(area);
  }
}

function openModal(id) {
  $(id).hidden = false;
}
function closeModal(id) {
  $(id).hidden = true;
}

function profileKey(uid) {
  return "ai-office-profile:" + uid;
}

function loadProfile(uid) {
  try {
    const raw = localStorage.getItem(profileKey(uid));
    if (raw) return JSON.parse(raw);
  } catch (error) {
    /* 무시 */
  }
  return null;
}

function saveProfile(uid, profile) {
  try {
    localStorage.setItem(profileKey(uid), JSON.stringify(profile));
  } catch (error) {
    /* 무시 */
  }
}

/* ------------------------------------------------------------------ */
/* 렌더                                                               */
/* ------------------------------------------------------------------ */

function renderRoomList() {
  const list = $("room-list");
  if (!state.rooms.length) {
    list.innerHTML = '<li class="room-empty">아직 사무실이 없어요.</li>';
    return;
  }
  list.innerHTML = state.rooms
    .slice()
    .sort((a, b) => L.toMillis(b.updatedAt) - L.toMillis(a.updatedAt))
    .map((room) => {
      const active = room.id === state.roomId ? " is-active" : "";
      const count = L.membersArray(room.members).length;
      return (
        '<li><button class="room-item' +
        active +
        '" type="button" data-room="' +
        L.escapeHtml(room.id) +
        '">' +
        '<span class="room-item-title">' +
        L.escapeHtml(room.title || "이름 없는 사무실") +
        "</span>" +
        '<span class="room-item-meta">' +
        L.escapeHtml(room.topic || "안건 없음") +
        " · " +
        count +
        "명</span></button></li>"
      );
    })
    .join("");
}

function renderHeader() {
  const room = state.room;
  $("header-room-title").textContent = room ? room.title || "온라인 사무실" : "온라인 사무실";
  $("user-chip").textContent = state.profile ? state.profile.icon + " " + state.profile.name : "";
  if (!room) {
    $("room-view").hidden = true;
    $("empty-state").hidden = false;
    return;
  }
  $("empty-state").hidden = true;
  $("room-view").hidden = false;
  $("room-title").textContent = room.title || "사무실";
  $("room-topic").textContent = room.topic ? "안건 · " + room.topic : "안건이 아직 없어요";
  const isOwner = state.user && room.ownerUid === state.user.uid;
  $("delete-room-btn").hidden = !isOwner;
}

function renderMembers() {
  const room = state.room;
  const box = $("member-badges");
  if (!room) {
    box.innerHTML = "";
    return;
  }
  const now = Date.now();
  box.innerHTML = L.membersArray(room.members)
    .map((member) => {
      const online = member.kind === "agent" ? false : L.isOnline(member.lastSeenAt, now);
      return (
        '<span class="member-badge" title="' +
        L.escapeHtml(member.role || "") +
        '">' +
        '<span class="member-dot" style="background:' +
        L.escapeHtml(member.color) +
        (online ? "" : ";opacity:.35") +
        '"></span>' +
        "<span>" +
        L.escapeHtml(member.icon) +
        " " +
        L.escapeHtml(member.name) +
        "</span>" +
        (member.role ? '<em>' + L.escapeHtml(member.role) + "</em>" : "") +
        "</span>"
      );
    })
    .join("");
}

function renderChat() {
  const log = $("chat-log");
  const messages = L.sortMessages(state.messages);
  if (!messages.length) {
    log.innerHTML =
      '<div class="chat-empty">' +
      '<p class="empty-emoji">💬</p>' +
      "<p>아직 발언이 없어요. 아래에 첫 발언을 남기거나 <strong>에이전트 초대</strong>로 다른 AI를 불러 보세요.</p>" +
      "</div>";
    return;
  }
  log.innerHTML = messages
    .map((message) => {
      const mine = state.user && message.authorUid === state.user.uid;
      const roundTag = message.meetingRound
        ? '<span class="badge-round">' + Number(message.meetingRound) + "턴</span>"
        : "";
      const kindTag =
        message.kind === "bridge"
          ? '<span class="badge-bridge">외부 AI</span>'
          : message.kind === "agent"
          ? '<span class="badge-agent">에이전트</span>'
          : "";
      return (
        '<article class="msg' +
        (mine ? " mine" : "") +
        (message.kind === "agent" || message.kind === "bridge" ? " is-agent" : "") +
        '">' +
        '<div class="msg-avatar" style="background:' +
        L.escapeHtml(message.authorColor || L.colorForUid(message.authorKey || message.authorName)) +
        '">' +
        L.escapeHtml(message.authorIcon || L.initials(message.authorName)) +
        "</div>" +
        '<div class="msg-body">' +
        '<div class="msg-meta">' +
        '<span class="msg-name">' +
        L.escapeHtml(message.authorName || "참여자") +
        "</span>" +
        (message.authorRole ? '<span class="msg-role">' + L.escapeHtml(message.authorRole) + "</span>" : "") +
        roundTag +
        kindTag +
        '<span class="msg-time">' +
        L.escapeHtml(L.formatTime(message.createdAt)) +
        "</span>" +
        "</div>" +
        '<div class="msg-text">' +
        L.escapeHtml(message.text || "") +
        "</div>" +
        "</div>" +
        "</article>"
      );
    })
    .join("");
  log.scrollTop = log.scrollHeight;
}

function renderMeetingBar() {
  const room = state.room;
  const bar = $("meeting-bar");
  const pills = $("turn-pills");
  if (!room) {
    bar.hidden = true;
    pills.hidden = true;
    return;
  }
  const meeting = L.normalizeMeeting(room.meeting, state.turns);
  state.meetingMode = meeting.active;
  state.turns = meeting.turns;
  bar.hidden = !meeting.active;
  pills.hidden = !meeting.active;
  document.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.classList.toggle("is-active", (btn.dataset.mode === "meeting") === meeting.active);
  });
  document.querySelectorAll(".pill").forEach((btn) => {
    btn.classList.toggle("is-active", Number(btn.dataset.turns) === meeting.turns);
  });
  if (!meeting.active) return;
  const done = Math.min(meeting.round - 1, meeting.turns);
  const finished = meeting.round > meeting.turns;
  $("meeting-progress-label").textContent = finished
    ? "회의 완료 · " + meeting.turns + " / " + meeting.turns + " 턴"
    : done + " / " + meeting.turns + " 턴 진행 · 다음은 " + (done + 1) + "턴";
  $("meeting-progress-fill").style.width = (finished ? 100 : L.meetingProgress(meeting.round, meeting.turns)) + "%";
  $("next-speaker").textContent = finished
    ? "요약을 확인하세요"
    : "다음 발언자 · " + L.nextSpeaker(room.members, meeting.round);
}

function renderTasks() {
  const grouped = L.groupTasks(state.tasks);
  ["todo", "doing", "done"].forEach((status) => {
    const list = $("tasks-" + status);
    const items = grouped[status];
    if (!items.length) {
      list.innerHTML = '<li class="task-empty">비어 있음</li>';
      return;
    }
    list.innerHTML = items
      .map((task) => {
        const prev = L.nextStatus(status, -1);
        const next = L.nextStatus(status, 1);
        return (
          '<li class="task-card">' +
          '<div class="task-title">' +
          L.escapeHtml(task.title || "") +
          "</div>" +
          '<div class="task-meta">' +
          (task.owner ? "<span>👤 " + L.escapeHtml(task.owner) + "</span>" : "") +
          '<span class="task-time">' +
          L.escapeHtml(L.formatTime(task.createdAt)) +
          "</span></div>" +
          '<div class="task-actions">' +
          (status !== "todo"
            ? '<button class="mini-btn" type="button" data-task-move="' +
              L.escapeHtml(task.id) +
              '" data-status="' +
              prev +
              '" title="' +
              L.statusLabel(prev) +
              '로">←</button>'
            : "") +
          (status !== "done"
            ? '<button class="mini-btn" type="button" data-task-move="' +
              L.escapeHtml(task.id) +
              '" data-status="' +
              next +
              '" title="' +
              L.statusLabel(next) +
              '로">→</button>'
            : "") +
          '<button class="mini-btn danger" type="button" data-task-delete="' +
          L.escapeHtml(task.id) +
          '" title="삭제">✕</button>' +
          "</div>" +
          "</li>"
        );
      })
      .join("");
  });
}

function speakerOptions() {
  const room = state.room;
  const options = [{ value: "me", label: "나 · " + (state.profile ? state.profile.name : "사용자") }];
  if (room) {
    L.membersArray(room.members)
      .filter((member) => member.kind === "agent")
      .forEach((member) => options.push({ value: member.key, label: member.icon + " " + member.name + (member.role ? " · " + member.role : "") }));
  }
  return options;
}

function renderSpeakerSelects() {
  const options = speakerOptions()
    .map((opt) => '<option value="' + L.escapeHtml(opt.value) + '">' + L.escapeHtml(opt.label) + "</option>")
    .join("");
  ["speaker-select", "bridge-agent", "task-owner"].forEach((id) => {
    const select = $(id);
    if (!select) return;
    const previous = select.value;
    select.innerHTML = options;
    const hasPrevious = previous && Array.from(select.options).some((opt) => opt.value === previous);
    if (hasPrevious) select.value = previous;
    // 외부 AI 브리지는 '초대 에이전트'로 올리는 것이 기본이므로 첫 에이전트를 골라 둔다
    if (id === "bridge-agent" && (!previous || previous === "me" || !hasPrevious)) {
      const firstAgent = Array.from(select.options).find((opt) => opt.value !== "me");
      if (firstAgent) select.value = firstAgent.value;
    }
  });
  const hint = $("compose-hint");
  const speaker = $("speaker-select").value;
  if (speaker && speaker !== "me") {
    const member = L.membersArray(state.room ? state.room.members : {}).find((item) => item.key === speaker);
    hint.textContent = (member ? member.name : "에이전트") + " 이름으로 발언이 올라갑니다.";
  } else {
    hint.textContent = "내 이름으로 발언합니다.";
  }
}

function renderInviteModal() {
  const room = state.room;
  if (!room) return;
  const link = L.buildInviteLink(location.origin + location.pathname, room.id, room.inviteCode);
  $("invite-link-input").value = link;
  $("invite-code-label").textContent = room.inviteCode || "-";
  $("invite-code-reset").hidden = !(state.user && room.ownerUid === state.user.uid);
  renderBridgePrompt();
  renderPeople();
}

function renderBridgePrompt() {
  const room = state.room;
  if (!room) return;
  const key = $("bridge-agent").value;
  const members = L.membersArray(room.members);
  const picked = members.find((member) => member.key === key) || members.find((member) => member.kind === "agent");
  const agent = picked
    ? { name: picked.name, role: picked.role }
    : { name: "초대 에이전트", role: "외부 AI" };
  $("bridge-prompt").value = L.bridgePrompt({ room, messages: state.messages, agent });
}

function renderPeople() {
  const room = state.room;
  const box = $("invite-people-list");
  if (!room) return;
  const isOwner = state.user && room.ownerUid === state.user.uid;
  const members = L.membersArray(room.members);
  box.innerHTML = members
    .map((member) => {
      const self = state.user && member.key === state.user.uid;
      const canRemove = isOwner && !self;
      return (
        '<li class="people-item">' +
        '<span class="member-dot" style="background:' +
        L.escapeHtml(member.color) +
        '"></span>' +
        "<span class=\"people-name\">" +
        L.escapeHtml(member.icon) +
        " " +
        L.escapeHtml(member.name) +
        "</span>" +
        '<span class="people-role">' +
        L.escapeHtml(member.role || "") +
        "</span>" +
        (self ? '<span class="people-tag">나</span>' : "") +
        (canRemove
          ? '<button class="mini-btn danger" type="button" data-remove-member="' +
            L.escapeHtml(member.key) +
            '" data-remove-uid="' +
            L.escapeHtml(member.kind === "human" ? member.uid : "") +
            '">내보내기</button>'
          : "") +
        "</li>"
      );
    })
    .join("");
}

function renderAll() {
  renderRoomList();
  renderHeader();
  renderMembers();
  renderChat();
  renderMeetingBar();
  renderTasks();
  renderSpeakerSelects();
}

/* ------------------------------------------------------------------ */
/* 사무실 구독                                                        */
/* ------------------------------------------------------------------ */

function clearRoomSubs() {
  state.unsubs.forEach((fn) => {
    try {
      fn();
    } catch (error) {
      /* 무시 */
    }
  });
  state.unsubs = [];
}

function stopRoomList() {
  if (state.roomsUnsub) {
    try {
      state.roomsUnsub();
    } catch (error) {
      /* 무시 */
    }
    state.roomsUnsub = null;
  }
}

function watchRooms() {
  const uid = state.user.uid;
  stopRoomList();
  state.roomsUnsub = withRuleRetry(
    (onError) =>
      state.store.watchRooms(
        uid,
        (rooms) => {
          hideBanner();
          state.rooms = rooms;
          renderRoomList();
          if (!state.roomId && rooms.length) {
            selectRoom(rooms[0].id);
          }
          if (!rooms.length) {
            state.roomId = "";
            state.room = null;
            renderHeader();
          }
        },
        onError
      ),
    (error) => {
      console.error(error);
      if (!state.user) return;
      showBanner("사무실 목록을 읽지 못했습니다: " + error.code + " — Firestore 규칙을 확인하세요.");
    }
  );
}

function selectRoom(roomId) {
  if (!roomId) return;
  clearRoomSubs();
  state.roomId = roomId;
  state.room = null;
  state.messages = [];
  state.tasks = [];
  document.body.classList.remove("sidebar-open");

  state.unsubs.push(
    withRuleRetry(
      (onError) =>
        state.store.watchRoom(
          roomId,
          (room) => {
            if (!room) {
              state.room = null;
              state.rooms = state.rooms.filter((item) => item.id !== roomId);
              state.roomId = "";
              renderAll();
              return;
            }
            hideBanner();
            state.room = room;
            renderHeader();
            renderMembers();
            renderMeetingBar();
            renderSpeakerSelects();
            renderPeople();
            if (!$("modal-invite").hidden) renderInviteModal();
          },
          onError
        ),
      (error) => {
        console.error(error);
        showBanner("사무실을 읽지 못했습니다: " + error.code);
      }
    )
  );
  state.unsubs.push(
    withRuleRetry(
      (onError) =>
        state.store.watchMessages(
          roomId,
          (messages) => {
            hideBanner();
            state.messages = messages;
            renderChat();
            if (!$("modal-invite").hidden) renderBridgePrompt();
            $("chat-status").textContent = "실시간 연결됨 · 발언 " + messages.length + "개";
          },
          onError
        ),
      (error) => {
        console.error(error);
        showBanner("발언을 읽지 못했습니다: " + error.code);
      }
    )
  );
  state.unsubs.push(
    withRuleRetry(
      (onError) =>
        state.store.watchTasks(
          roomId,
          (tasks) => {
            state.tasks = tasks;
            renderTasks();
          },
          onError
        ),
      (error) => {
        console.error(error);
      }
    )
  );
  renderAll();
}

/* ------------------------------------------------------------------ */
/* 동작                                                               */
/* ------------------------------------------------------------------ */

async function createRoom() {
  const check = L.validateRoomInput({ title: $("new-room-name").value, topic: $("new-room-topic").value });
  if (!check.ok) {
    const errorBox = $("new-room-error");
    errorBox.textContent = check.errors.title || check.errors.topic;
    errorBox.hidden = false;
    return;
  }
  const uid = state.user.uid;
  const inviteCode = L.randomCode(6);
  const members = {};
  members[uid] = L.memberEntry({
    name: state.profile.name,
    role: "사용자",
    icon: state.profile.icon || "🙋",
    color: state.profile.color || L.colorForUid(uid),
    kind: "human",
    uid: uid,
    joinedAt: Date.now(),
  });
  if ($("new-room-seed-pickle").checked) {
    members["agent-pickle"] = L.memberEntry({
      key: "agent-pickle",
      name: "피클(오이지)",
      role: "비서 AI",
      icon: "🥒",
      color: "#2ee6a8",
      kind: "agent",
      joinedAt: Date.now() + 1,
    });
  }
  const data = {
    title: check.title,
    topic: check.topic,
    ownerUid: uid,
    ownerName: state.profile.name,
    inviteCode: inviteCode,
    members: members,
    memberUids: [uid],
    meeting: { active: false, turns: 4, round: 1 },
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    const roomId = await state.store.createRoom(data);
    closeModal("modal-new-room");
    $("new-room-name").value = "";
    $("new-room-topic").value = "";
    $("new-room-error").hidden = true;
    toast("사무실을 만들었어요");
    selectRoom(roomId);
  } catch (error) {
    console.error(error);
    const errorBox = $("new-room-error");
    errorBox.textContent = "만들지 못했습니다: " + error.code + " — " + error.message;
    errorBox.hidden = false;
  }
}

function speakerPayload() {
  const key = $("speaker-select").value;
  if (key && key !== "me") {
    const member = L.membersArray(state.room.members).find((item) => item.key === key);
    if (member) {
      return {
        authorKey: member.key,
        authorName: member.name,
        authorRole: member.role,
        authorColor: member.color,
        authorIcon: member.icon,
        kind: "agent",
      };
    }
  }
  return {
    authorKey: state.user.uid,
    authorName: state.profile.name,
    authorRole: state.profile.role || "사용자",
    authorColor: state.profile.color || L.colorForUid(state.user.uid),
    authorIcon: state.profile.icon || "🙋",
    kind: "chat",
  };
}

async function sendMessage(text, payloadOverride) {
  const room = state.room;
  if (!room) return;
  const value = String(text || "").trim();
  if (!value) return;
  const meeting = L.normalizeMeeting(room.meeting, state.turns);
  const base = payloadOverride || speakerPayload();
  const message = Object.assign({}, base, {
    authorUid: state.user.uid,
    text: value.slice(0, 4000),
    meetingRound: meeting.active ? meeting.round : null,
    meetingTurns: meeting.active ? meeting.turns : null,
  });
  try {
    await state.store.addMessage(room.id, message);
    if (meeting.active) {
      await state.store.patchRoom(room.id, { "meeting.round": meeting.round + 1 });
    }
    if (!state.store.demo) await state.store.touchPresence(room.id, state.user.uid);
  } catch (error) {
    console.error(error);
    showBanner("발언을 올리지 못했습니다: " + error.code + " — " + error.message);
  }
}

async function setMeeting(active, turns) {
  const room = state.room;
  if (!room) return;
  const meeting = L.normalizeMeeting(room.meeting, state.turns);
  const patch = {
    "meeting.active": active,
    "meeting.turns": turns || meeting.turns,
    "meeting.round": 1,
  };
  try {
    await state.store.patchRoom(room.id, patch);
  } catch (error) {
    console.error(error);
    showBanner("회의 설정을 바꾸지 못했습니다: " + error.code);
  }
}

async function addTask() {
  const room = state.room;
  if (!room) return;
  const title = $("task-input").value.trim();
  if (!title) return;
  const ownerKey = $("task-owner").value;
  const member = L.membersArray(room.members).find((item) => item.key === ownerKey);
  try {
    await state.store.addTask(room.id, {
      title: title.slice(0, 200),
      status: "todo",
      owner: member ? member.name : state.profile.name,
      createdBy: state.user.uid,
    });
    $("task-input").value = "";
    toast("지시를 추가했어요");
  } catch (error) {
    console.error(error);
    showBanner("지시를 추가하지 못했습니다: " + error.code);
  }
}

/* ------------------------------------------------------------------ */
/* 로그인 · 참여                                                      */
/* ------------------------------------------------------------------ */

function defaultProfile(user) {
  const stored = loadProfile(user.uid);
  if (stored) return stored;
  const name = user.displayName || (user.isAnonymous ? "게스트" : "사용자");
  return {
    name: name,
    role: "사용자",
    icon: user.isAnonymous ? "🙋" : "🙋",
    color: L.colorForUid(user.uid),
  };
}

async function afterSignIn(user) {
  state.user = user;
  state.profile = defaultProfile(user);
  $("login-screen").hidden = true;
  $("app-screen").hidden = false;

  const pending = state.pendingInvite;
  if (pending && pending.roomId) {
    let room = pending.room || null;
    if (!room && state.store.getRoom) {
      try {
        room = await state.store.getRoom(pending.roomId);
      } catch (error) {
        console.error(error);
      }
    }
    if (room && L.inviteMatches(room, pending.code)) {
      const already = (room.memberUids || []).indexOf(user.uid) !== -1;
      if (already) {
        state.pendingInvite = null;
        watchRooms();
        selectRoom(room.id);
        return;
      }
      openJoinModal(room, pending.code);
      watchRooms();
      return;
    }
    showBanner("초대 링크가 만료되었거나 코드가 맞지 않습니다. 사무실 목록에서 다시 시도해 주세요.");
    state.pendingInvite = null;
  }

  if (!loadProfile(user.uid) && state.profile.name === "게스트") {
    openJoinModal(null, "");
  }
  watchRooms();
  setInterval(() => {
    if (state.room && state.user && !state.store.demo) {
      state.store.touchPresence(state.room.id, state.user.uid).catch(() => {});
    }
  }, 90000);
}

function openJoinModal(room, code) {
  state.joinTarget = room ? { id: room.id, code: code } : null;
  state.joinColor = L.colorForUid(state.user.uid);
  $("join-room-summary").innerHTML = room
    ? "🏢 <strong>" + L.escapeHtml(room.title || "초대받은 사무실") + "</strong><br /><span class=\"hint\">" +
      L.escapeHtml(room.topic || "안건 없음") + "</span>"
    : "<span class=\"hint\">앱에서 보일 이름과 역할을 정해 주세요.</span>";
  $("join-name").value = state.profile.name === "게스트" ? "" : state.profile.name;
  $("join-role").value = state.profile.role || "사용자";
  $("join-icon").value = state.profile.icon || "🙋";
  $("join-error").hidden = true;
  renderJoinColors();
  openModal("modal-join");
}

function renderJoinColors() {
  $("join-colors").innerHTML = L.PALETTE.map(
    (color) =>
      '<button type="button" class="color-chip' +
      (color === state.joinColor ? " is-active" : "") +
      '" data-color="' +
      color +
      '" style="background:' +
      color +
      '" aria-label="' +
      color +
      '"></button>'
  ).join("");
}

async function submitJoin() {
  const check = L.validateAgentInput({ name: $("join-name").value, role: $("join-role").value });
  if (!check.ok) {
    $("join-error").textContent = check.errors.name || check.errors.role;
    $("join-error").hidden = false;
    return;
  }
  const icon = ($("join-icon").value || "🤖").slice(0, 4);
  const profile = { name: check.name, role: check.role, icon: icon, color: state.joinColor };
  state.profile = profile;
  saveProfile(state.user.uid, profile);
  try {
    if (!state.user.displayName && state.auth) {
      await updateProfile(state.user, { displayName: check.name }).catch(() => {});
    }
  } catch (error) {
    /* 무시 */
  }

  const target = state.joinTarget;
  if (target) {
    try {
      await state.store.joinRoom(
        target.id,
        state.user.uid,
        L.memberEntry({
          name: profile.name,
          role: profile.role,
          icon: profile.icon,
          color: profile.color,
          kind: "human",
          uid: state.user.uid,
          inviteCode: target.code,
        })
      );
      state.pendingInvite = null;
      closeModal("modal-join");
      toast("사무실에 참여했어요");
      watchRooms();
      selectRoom(target.id);
      return;
    } catch (error) {
      console.error(error);
      $("join-error").textContent = "참여하지 못했습니다: " + error.code + " — " + error.message;
      $("join-error").hidden = false;
      return;
    }
  }
  closeModal("modal-join");
  watchRooms();
  renderAll();
}

/* ------------------------------------------------------------------ */
/* 이벤트                                                             */
/* ------------------------------------------------------------------ */

function bindEvents() {
  $("google-login").addEventListener("click", async () => {
    $("login-message").textContent = "";
    try {
      const provider = new GoogleAuthProvider();
      await signInWithPopup(state.auth, provider);
    } catch (error) {
      console.error(error);
      $("login-message").textContent = "Google 로그인 실패: " + (error.code || error.message);
    }
  });

  $("anon-login").addEventListener("click", async () => {
    $("login-message").textContent = "";
    try {
      await signInAnonymously(state.auth);
    } catch (error) {
      console.error(error);
      $("login-message").textContent = "익명 로그인 실패: " + (error.code || error.message);
    }
  });

  $("logout-button").addEventListener("click", async () => {
    stopRoomList();
    clearRoomSubs();
    hideBanner();
    state.user = null;
    state.room = null;
    state.roomId = "";
    state.rooms = [];
    if (DEMO) {
      location.reload();
      return;
    }
    await signOut(state.auth);
    $("app-screen").hidden = true;
    $("login-screen").hidden = false;
  });

  $("sidebar-toggle").addEventListener("click", () => document.body.classList.toggle("sidebar-open"));

  $("room-list").addEventListener("click", (event) => {
    const button = event.target.closest("[data-room]");
    if (button) selectRoom(button.dataset.room);
  });

  ["new-room-btn", "empty-new-room"].forEach((id) =>
    $(id).addEventListener("click", () => {
      $("new-room-error").hidden = true;
      openModal("modal-new-room");
      $("new-room-name").focus();
    })
  );

  document.querySelectorAll("[data-close]").forEach((button) =>
    button.addEventListener("click", () => closeModal(button.dataset.close))
  );

  document.querySelectorAll(".modal").forEach((modal) =>
    modal.addEventListener("click", (event) => {
      if (event.target === modal) modal.hidden = true;
    })
  );

  $("create-room-btn").addEventListener("click", createRoom);

  $("invite-btn").addEventListener("click", () => {
    renderInviteModal();
    openModal("modal-invite");
  });

  document.querySelectorAll("[data-invite-tab]").forEach((tab) =>
    tab.addEventListener("click", () => {
      document.querySelectorAll("[data-invite-tab]").forEach((item) => item.classList.toggle("is-active", item === tab));
      ["link", "bridge", "people"].forEach((name) => {
        $("invite-tab-" + name).hidden = tab.dataset.inviteTab !== name;
      });
      if (tab.dataset.inviteTab === "bridge") renderBridgePrompt();
      if (tab.dataset.inviteTab === "people") renderPeople();
    })
  );

  document.querySelectorAll("[data-copy-target]").forEach((button) =>
    button.addEventListener("click", () => {
      const target = $(button.dataset.copyTarget);
      copyText(target.value, button.textContent.trim());
    })
  );

  $("bridge-agent").addEventListener("change", renderBridgePrompt);

  $("invite-code-reset").addEventListener("click", async () => {
    if (!state.room) return;
    if (!confirm("초대 코드를 새로 만들까요? 기존 링크로는 더 이상 들어올 수 없습니다.")) return;
    try {
      await state.store.patchRoom(state.room.id, { inviteCode: L.randomCode(6) });
      toast("초대 코드를 새로 만들었어요");
      setTimeout(renderInviteModal, 400);
    } catch (error) {
      console.error(error);
      showBanner("초대 코드를 바꾸지 못했습니다: " + error.code);
    }
  });

  $("bridge-post").addEventListener("click", async () => {
    const text = $("bridge-answer").value.trim();
    if (!text) {
      toast("붙여넣은 답변이 없어요.");
      return;
    }
    const key = $("bridge-agent").value;
    const member = L.membersArray(state.room ? state.room.members : {}).find((item) => item.key === key);
    const payload = member
      ? {
          authorKey: member.key,
          authorName: member.name,
          authorRole: member.role,
          authorColor: member.color,
          authorIcon: member.icon,
          kind: "bridge",
        }
      : null;
    await sendMessage(text, payload);
    $("bridge-answer").value = "";
    closeModal("modal-invite");
    toast("답변을 초대 에이전트 발언으로 올렸어요");
  });

  $("invite-people-list").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-remove-member]");
    if (!button) return;
    const key = button.dataset.removeMember;
    if (!confirm("이 참여자를 사무실에서 내보낼까요?")) return;
    try {
      await state.store.removeMember(state.room.id, key, button.dataset.removeUid || "");
      toast("내보냈어요");
    } catch (error) {
      console.error(error);
      showBanner("내보내지 못했습니다: " + error.code);
    }
  });

  $("delete-room-btn").addEventListener("click", async () => {
    if (!state.room) return;
    if (!confirm('"' + state.room.title + '" 사무실을 삭제할까요? 발언과 지시도 함께 지워집니다.')) return;
    const target = state.room.id;
    try {
      await state.store.deleteRoom(target);
      state.roomId = "";
      state.room = null;
      clearRoomSubs();
      renderAll();
      toast("사무실을 삭제했어요");
    } catch (error) {
      console.error(error);
      showBanner("삭제하지 못했습니다: " + error.code);
    }
  });

  document.querySelectorAll(".tab").forEach((tab) =>
    tab.addEventListener("click", () => {
      state.view = tab.dataset.view;
      document.querySelectorAll(".tab").forEach((item) => {
        const active = item === tab;
        item.classList.toggle("is-active", active);
        item.setAttribute("aria-selected", active ? "true" : "false");
      });
      $("view-chat").hidden = state.view !== "chat";
      $("view-tasks").hidden = state.view !== "tasks";
    })
  );

  document.querySelectorAll(".mode-btn").forEach((button) =>
    button.addEventListener("click", () => setMeeting(button.dataset.mode === "meeting", state.turns))
  );

  document.querySelectorAll(".pill").forEach((button) =>
    button.addEventListener("click", () => setMeeting(true, Number(button.dataset.turns)))
  );

  $("chat-send").addEventListener("click", async () => {
    const input = $("chat-input");
    const text = input.value;
    input.value = "";
    await sendMessage(text);
  });

  $("chat-input").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      $("chat-send").click();
    }
  });

  $("speaker-select").addEventListener("change", renderSpeakerSelects);

  $("task-form").addEventListener("submit", (event) => {
    event.preventDefault();
    addTask();
  });

  $("tasks-doing").addEventListener("click", () => {});
  ["tasks-todo", "tasks-doing", "tasks-done"].forEach((id) =>
    $(id).addEventListener("click", async (event) => {
      const move = event.target.closest("[data-task-move]");
      const remove = event.target.closest("[data-task-delete]");
      try {
        if (move) await state.store.patchTask(state.room.id, move.dataset.taskMove, { status: move.dataset.status });
        if (remove) await state.store.deleteTask(state.room.id, remove.dataset.taskDelete);
      } catch (error) {
        console.error(error);
        showBanner("지시를 바꾸지 못했습니다: " + error.code);
      }
    })
  );

  $("summary-btn").addEventListener("click", () => {
    if (!state.room) return;
    $("summary-text").value = L.meetingSummary({ room: state.room, messages: state.messages, tasks: state.tasks });
    openModal("modal-summary");
  });

  $("summary-download").addEventListener("click", () => {
    const blob = new Blob([$("summary-text").value], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = ((state.room && state.room.title) || "회의요약") + "-요약.md";
    link.click();
    URL.revokeObjectURL(url);
  });

  $("join-colors").addEventListener("click", (event) => {
    const chip = event.target.closest("[data-color]");
    if (!chip) return;
    state.joinColor = chip.dataset.color;
    renderJoinColors();
  });

  $("join-submit").addEventListener("click", submitJoin);
}

/* ------------------------------------------------------------------ */
/* 시작                                                               */
/* ------------------------------------------------------------------ */

async function boot() {
  const parsed = L.parseRoomParams(location.search);
  if (parsed.roomId) {
    state.pendingInvite = { roomId: parsed.roomId, code: parsed.inviteCode, room: null };
    const notice = $("invite-notice");
    notice.hidden = false;
    notice.textContent = parsed.inviteCode
      ? "초대 링크로 들어왔어요. 로그인하면 바로 사무실로 안내합니다."
      : "사무실 링크로 들어왔어요. 로그인하면 바로 참여합니다.";
  }

  if (DEMO) {
    state.store = createDemoStore();
    state.auth = null;
    $("google-login").hidden = true;
    $("anon-login").hidden = true;
    state.user = { uid: "demo-owner", displayName: "김의영", isAnonymous: true };
    state.profile = loadProfile("demo-owner") || { name: "김의영", role: "사용자", icon: "🙋", color: "#5b9dff" };
    $("login-screen").hidden = true;
    $("app-screen").hidden = false;
    watchRooms();
    selectRoom("demo-room");
    bindEvents();
    return;
  }

  if (!CFG.FIREBASE_CONFIG || !CFG.FIREBASE_CONFIG.projectId) {
    showBanner("config.js 에 Firebase 설정이 없습니다. Firebase 콘솔의 firebaseConfig 를 넣어 주세요.");
    return;
  }

  const app = initializeApp(CFG.FIREBASE_CONFIG);
  const auth = getAuth(app);
  const db = getFirestore(app);
  state.auth = auth;
  state.store = createFirebaseStore({ app, auth, db });
  bindEvents();

  onAuthStateChanged(auth, (user) => {
    if (user) {
      afterSignIn(user);
    } else {
      state.user = null;
      stopRoomList();
      clearRoomSubs();
      hideBanner();
      $("app-screen").hidden = true;
      $("login-screen").hidden = false;
      closeModal("modal-join");
    }
  });
}

boot();
