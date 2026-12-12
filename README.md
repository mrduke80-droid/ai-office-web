# 온라인 사무실 (ai-office-web)

**Firebase 실시간 사무실**입니다. 사무실(회의실)을 열고, **초대 링크 한 줄로 다른 에이전트를 불러** 같은 화면에서
회의하고, 비서실 지시를 관리합니다. 빌드 도구 없이 HTML/CSS/JS + Firebase Web SDK(CDN)만으로 동작하며
GitHub Pages에 그대로 올라갑니다.

- 라이브: <https://mrduke80-droid.github.io/ai-office-web/>
- Firebase 프로젝트: `pm-story` (Spark 무료 요금제) · Firestore 리전 `asia-northeast3 (Seoul)`
- 로그인: Google(`mrduke80@gmail.com`) + 익명(초대받은 사람이 계정 없이 바로 입장)

## 화면

| 영역 | 내용 |
| --- | --- |
| 사무실 목록(왼쪽) | 내가 참여한 사무실만 보입니다. `+ 새 사무실`로 생성, 클릭으로 전환 |
| 사무실 머리 | 이름·안건·참여자 배지(색·아이콘·온라인 점), `👥 에이전트 초대`, 소유자만 `사무실 삭제` |
| 💬 회의실 | 실시간 발언(Firestore `onSnapshot`), `1회 발언` / `자동 회의`, **4·6·8턴 진행바 + 다음 발언자**, `회의 요약`(복사·.md 저장) |
| 🗂 비서실 지시 | 할 일 / 진행 중 / 완료 3열 보드, 담당 지정, 화살표로 상태 이동, 삭제 |
| 발언자 선택 | 내 이름 또는 사무실의 에이전트(예: `피클(오이지)`) 이름으로 발언 |

## 에이전트 초대 (핵심)

`👥 에이전트 초대` 모달에 세 가지 방법이 있습니다.

1. **🔗 초대 링크** — `…/ai-office-web/?room=방ID&invite=초대코드` 형식의 링크를 복사해 전달합니다.
   링크를 연 사람은 이름·역할(페르소나)·아이콘·색을 고르고 **바로 입장**합니다(로그인 없으면 익명 계정).
   참여가 끝나면 사무실 목록에 자동으로 추가됩니다.
2. **🧠 외부 AI 브리지** — ChatGPT·Claude·메타 뮤즈 등에 붙여 넣을 **초대 프롬프트**를 만들어 줍니다
   (사무실·안건·참여자·최근 발언·요청 형식 포함). 돌아온 답변을 붙여 넣고 발언자를 고르면
   **초대 에이전트의 발언으로** 사무실에 올라갑니다.
3. **👥 참여자** — 지금 참여 중인 사람/에이전트 목록. 소유자는 내보내기를 할 수 있습니다.

## 구조

```
ai-office-web/
├── index.html          # 로그인 + 사무실 화면 + 초대/요약 모달
├── styles.css          # 다크/라이트 대시보드, 900px·430px 반응형
├── logic.js            # 순수 헬퍼(초대 링크, 브리지 프롬프트, 회의 요약, 정렬 …) — 테스트 대상
├── app.js              # Firebase 초기화·인증·Firestore 실시간 구독·렌더링 (ES 모듈)
├── config.js           # firebaseConfig (공개 식별자)
├── config.example.js   # 설정 예시
├── firestore.rules     # 콘솔에 게시한 보안 규칙 원본
└── tests/
    ├── logic.test.js   # 순수 함수 검사 25개
    ├── logic.test.html # 브라우저에서 같은 검사 실행
    ├── run_js_tests.py # Node 없이 quickjs로 실행
    ├── check_static.py # 파일·구조·비밀값·규칙 검사 43개
    └── mobile-preview.html # 390px 데모 미리보기
```

## Firestore 문서 구조

```
rooms/{roomId}
  title, topic, ownerUid, ownerName, inviteCode
  members: { <uid|agentKey>: { name, role, icon, color, kind: human|agent, uid, inviteCode, joinedAt, lastSeenAt } }
  memberUids: [uid, …]                  # 목록 조회(array-contains)와 규칙 검사용
  meeting: { active, turns: 4|6|8, round }
  createdAt, updatedAt

rooms/{roomId}/messages/{id}  text, authorUid, authorKey, authorName, authorRole, authorColor, authorIcon,
                              kind: chat|agent|bridge, meetingRound, meetingTurns, createdAt
rooms/{roomId}/tasks/{id}     title, status: todo|doing|done, owner, createdBy, createdAt, updatedAt
```

## 보안 규칙 요약 (`firestore.rules`)

- 로그인한 사용자만 접근합니다(`request.auth != null`).
- 사무실 목록은 `memberUids` 에 내 uid 가 있는 방만 조회됩니다.
- 초대 링크로 들어온 사람은 **초대 코드가 일치할 때 본인 항목만** `members` 에 추가할 수 있습니다.
- 발언/지시는 그 사무실의 멤버만 읽고 쓸 수 있고, 발언의 `authorUid` 는 반드시 자기 uid 입니다.
- 사무실 삭제는 소유자만 가능합니다.

규칙을 바꿀 때는 Firebase 콘솔 → Firestore → 규칙에 이 파일 내용을 그대로 붙여넣고 **게시**합니다.

## 테스트

```bash
python3 tests/check_static.py     # 구조·설정·비밀값·규칙 43개
python3 tests/run_js_tests.py     # logic.js 순수 함수 25개 (quickjs)
# 브라우저에서 보려면 tests/logic.test.html
```

## 데모 모드

주소에 `?demo=1` 을 붙이면 Firebase에 연결하지 않고 샘플 사무실 데이터로 화면을 볼 수 있습니다.
`tests/mobile-preview.html` 은 이 모드를 390px 폭으로 보여 줍니다.
