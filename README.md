# 광고 시스템 (Firebase)

Firebase 프로젝트 `ad47-d9377` 의 Firestore + Authentication 을 씁니다. SDK 없이 REST 로 호출하므로 빌드가 필요 없고, Appwrite 처럼 도메인을 등록하지 않아도 CORS 오류가 나지 않습니다.

## Firebase 콘솔 설정 (한 번만)
1. **Build → Firestore Database → 데이터베이스 만들기**: 위치는 `asia-northeast3 (서울)`, 프로덕션 모드로 만듭니다.
2. **Firestore → 규칙** 탭에 `firestore.rules` 내용을 통째로 붙여넣고 **게시**합니다.
3. **Build → Authentication → 시작하기 → 이메일/비밀번호** 를 사용 설정합니다.
4. **Authentication → Users → 사용자 추가** 로 관리자 계정을 만들고, 표시되는 **사용자 UID** 를 복사합니다.
5. **Firestore → 데이터 → 컬렉션 시작**: 컬렉션 ID `admins`, 문서 ID 에 방금 복사한 UID, 필드는 아무거나 하나(예: `name` = `관리자`)를 넣고 저장합니다.
   이 문서가 있는 계정만 관리자입니다.

`ads`, `reports` 컬렉션은 첫 광고 등록, 첫 신고 때 자동으로 생깁니다.

## 배포
이 폴더의 파일을 GitHub 에 올리고 정적 사이트로 배포합니다 (Render Static Site, GitHub Pages 등). 빌드 명령 없음, 출력 폴더 `.`

## 사이트에 넣기
`</body>` 앞에 한 줄 추가:

    <script src="https://광고파일을-올린-주소/ad.js" defer></script>

관리자: `https://광고파일을-올린-주소/admin.html`

## 알아둘 점
- `ad.js` 의 apiKey 는 공개돼도 되는 값입니다. 보호는 `firestore.rules` 가 합니다.
  더 막고 싶으면 Google Cloud 콘솔 → API 및 서비스 → 사용자 인증 정보 → 해당 키 → 웹사이트 제한에 광고를 띄울 도메인과 관리자 도메인을 추가하세요.
- 방문자는 `게시 중` 광고만 읽을 수 있습니다. 숨긴 광고는 외부에서 조회되지 않습니다.
- 신고는 비로그인으로 들어오지만 상태 `pending` 고정, 서버 시간 기록, 존재하는 광고에만 가능하도록 규칙에서 검사합니다. 장난 신고 자체는 막을 수 없습니다.
- 신고 블라인드는 신고한 브라우저 + 그 사이트에 저장됩니다. 저장 데이터를 지우면 다시 보입니다.
- 도메인 지정은 `www.` 유무를 같게 봅니다. 경로 `/blog` 는 `/blog`, `/blog/...` 에만 뜨고 `/blogger` 에는 안 뜹니다.
- 사이트의 CSP 가 외부 스크립트를 막으면 `script-src`(광고 주소), `connect-src`(`https://firestore.googleapis.com`), `img-src`(이미지) 허용이 필요합니다.
- Appwrite 에 있던 광고 데이터는 옮겨지지 않습니다. 관리자 페이지에서 다시 등록하세요.
