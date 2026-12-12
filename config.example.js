/**
 * AI 비서실 대시보드 — 설정 예시
 *
 * 1) 이 파일을 `config.js`로 복사한 뒤 값을 채웁니다.
 * 2) GitHub Pages에 올리는 파일에는 비밀값(공용 키·세션 키)을 절대 넣지 않습니다.
 *    여기 들어가는 두 값은 공개되어도 되는 식별자입니다.
 */
window.AI_OFFICE_CONFIG = {
  // 릴레이 서버 주소 (Render 무료 웹 서비스 주소). 끝에 / 는 없어도 됩니다.
  RELAY_BASE_URL: "https://ai-office-relay.onrender.com",

  // Google OAuth 웹 클라이언트 ID (서버의 GOOGLE_CLIENT_ID와 같은 값)
  GOOGLE_CLIENT_ID: "000000000000-xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx.apps.googleusercontent.com",

  // 서버 없이 화면만 미리 볼 때 true (배포할 때는 false)
  DEMO_MODE: false,
};
