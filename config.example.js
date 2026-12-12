/**
 * 온라인 사무실 — Firebase 웹 설정 예시
 *
 * Firebase 콘솔 → 프로젝트 설정 → 내 앱 → 웹 앱(</>) 의 firebaseConfig 값을 그대로 붙여 넣으세요.
 * 이 값들은 클라이언트 공개 식별자입니다. 서비스 계정 키 같은 비밀값은 넣지 마세요.
 */
window.AI_OFFICE_CONFIG = {
  FIREBASE_CONFIG: {
    apiKey: "AIza...",
    authDomain: "<프로젝트ID>.firebaseapp.com",
    projectId: "<프로젝트ID>",
    storageBucket: "<프로젝트ID>.firebasestorage.app",
    messagingSenderId: "000000000000",
    appId: "1:000000000000:web:0000000000000000000000",
  },

  DEMO_MODE: false,
};
