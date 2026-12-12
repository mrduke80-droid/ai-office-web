# AI 비서실 대시보드 (ai-office-web)

피클 AI와 메타 뮤즈가 같은 방에서 회의하는 **정적 대시보드**입니다. GitHub Pages에 그대로 올리고,
`config.js`에 릴레이 서버 주소와 Google 클라이언트 ID만 채우면 됩니다. 빌드 도구 없음(HTML/CSS/JS).

## 화면

- **로그인 게이트**: Google Identity Services 로그인 → 세션 토큰은 `sessionStorage`에만. `401`이면 로그아웃 화면.
- **탭 1 · 비서실 지시**: 대상(`web` / `agent-room` / `pickle`) 선택 → 1회 질문, **25초 폴링**,
  화면에 뜨면 즉시 `ack`.
- **탭 2 · 에이전트 채팅방**: **28초마다** `/api/agent-chat/feed` 동기화, 말풍선 대화,
  '정리 · 되돌리기'는 화면에서만(서버 기록 그대로).
- **3인 구분**: 나 = 오른쪽 노랑 `#FEE500`, 피클 AI = 왼쪽 민트, 메타 뮤즈 = 왼쪽 연보라.
  아바타·이름표·말풍선 색이 모두 분리되어 있습니다.
- **회의 표시**: 1턴 머리말(`[자동 회의 n/N] 주제:`)은 떼고 주제 원문만. 2턴 이후 중계문은
  노란 말풍선 대신 가운데 배지 `🤝 회의 2/4 · 피클AI에게 전달 중`으로 접어 표시. 메시지마다 `회의 n/N` 배지.
- **입력창 위 토글**: `💬 1회 질문` / `🤝 자동 회의`. 회의를 켜면 `4턴 / 6턴 / 8턴` 알약(기본 4턴)이 뜨고,
  고른 값을 `meeting_turns`로 보냅니다. 선택은 `sessionStorage`에 남고 안내 문구·placeholder도 턴 수에 맞춰 바뀝니다.
- **반응형**: 390px 모바일까지 레이아웃이 무너지지 않게 조정. `tests/mobile-preview.html`로 390px 미리보기.

## 파일 구조

```
ai-office-web/
├── index.html            # 로그인 화면 + 두 탭
├── styles.css            # 3인 색상, 말풍선, 390px 미디어쿼리
├── app.js                # 인증·폴링·렌더링 (비밀값 없음)
├── config.js             # 플레이스홀더 (배포 전 두 값 채우기)
├── config.example.js     # 설정 예시
├── tests/
│   ├── helpers.test.js   # 순수 함수 검사 17개 (엔진 독립)
│   ├── helpers.test.html # 브라우저에서 같은 검사 실행
│   ├── run_js_tests.py   # Node 없이 quickjs로 실행
│   └── mobile-preview.html
├── .nojekyll
└── README.md
```

## 설정

`config.js`에 **두 값만** 채웁니다. 이 파일은 공개되어도 되는 값만 담습니다.

```js
window.AI_OFFICE_CONFIG = {
  RELAY_BASE_URL: "https://ai-office-relay.onrender.com", // ④ Render 주소
  GOOGLE_CLIENT_ID: "....apps.googleusercontent.com",     // ① OAuth 웹 클라이언트 ID
  DEMO_MODE: false,
};
```

> `RELAY_SHARED_KEY`, `SESSION_SECRET`, `GITHUB_TOKEN` 같은 비밀값은 **절대 이 저장소에 넣지 않습니다.**
> 그것들은 릴레이 서버(Render)의 환경변수에만 있습니다.

## GitHub Pages 배포

```bash
git clone https://github.com/<아이디>/ai-office-web.git
cd ai-office-web
# 이 폴더의 파일을 그대로 복사한 뒤 config.js 값을 채우고
git add -A && git commit -m "AI 비서실 대시보드" && git push origin main
```

그다음 GitHub 저장소 → **Settings → Pages** → Source: `Deploy from a branch` → Branch: `main` / `/ (root)` → Save.
1~2분 뒤 `https://<아이디>.github.io/ai-office-web/`에서 열립니다.
이 주소를 릴레이 서버의 `ALLOWED_ORIGINS`에 넣으세요.

Google Cloud Console의 OAuth 클라이언트에는 **승인된 JavaScript 원본**으로
`https://<아이디>.github.io`를 추가해야 로그인 버튼이 동작합니다.

## 로컬 미리보기 (서버 없이)

```bash
python3 -m http.server 8000      # 이 폴더에서
# http://localhost:8000/index.html?demo=1
```

`?demo=1` 또는 `config.js`의 `DEMO_MODE: true`는 **데모 모드**입니다. 네트워크를 타지 않고
샘플 회의(4턴)와 대기 메시지로 화면을 보여 줍니다. 실제 배포에서는 `false`로 두세요.

## 테스트

```bash
node tests/helpers.test.js            # Node가 있을 때
python3 tests/run_js_tests.py         # Node가 없을 때(quickjs)
# 브라우저에서 보려면 tests/helpers.test.html 열기
```

검사 항목: 회의 머리말 파싱/제거, 1턴 주제 원문 표시, 중계문 배지 문구, 3인 구분,
턴 수 제한(4·6·8, 기본 4), 전송 페이로드(`meeting_turns`, `source`), 안내 문구·placeholder,
상태줄, 대화 노드 순서, HTML 이스케이프, 대기 미리보기.

## 보안 메모

- 세션 토큰은 `sessionStorage`에만 저장(탭 닫으면 사라짐). `localStorage`·쿠키 사용 안 함.
- 모든 요청은 `Authorization: Bearer <세션>` 헤더로. `401`이면 즉시 로그아웃 화면.
- 화면에 넣는 모든 텍스트는 `escapeHtml`을 거칩니다.
- 정적 페이지이므로 서버 비밀값이 존재하지 않습니다.
