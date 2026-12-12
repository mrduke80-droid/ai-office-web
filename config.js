/**
 * 온라인 사무실 — Firebase 웹 설정
 *
 * 여기 들어가는 값은 Firebase 웹 앱의 공개 식별자입니다(브라우저에 노출되는 것이 정상).
 * 비밀 키(서비스 계정, Admin SDK 키)는 절대 이 파일에 넣지 마세요.
 * 이 프로젝트는 Firebase Spark(무료) 요금제를 씁니다.
 */
window.AI_OFFICE_CONFIG = {
  FIREBASE_CONFIG: {
    apiKey: "AIzaSyAKwvCCRRfJJ238NNFKez9fRHX090JUQjk",
    authDomain: "pm-story.firebaseapp.com",
    projectId: "pm-story",
    storageBucket: "pm-story.firebasestorage.app",
    messagingSenderId: "99666127568",
    appId: "1:99666127568:web:4e22f0f1001afc24cc4cd5",
  },

  // 서버 없이 화면만 확인하려면 true (또는 주소에 ?demo=1)
  DEMO_MODE: false,
};
