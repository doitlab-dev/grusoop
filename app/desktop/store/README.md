# Microsoft Store 제출 자료

Partner Center(https://partner.microsoft.com/dashboard)의 Grusoop 제출 화면에 아래 내용을 칸별로 붙여 넣는다.
앱 화면이 한국어뿐이라 패키지 언어는 **한국어(ko-KR) 하나**로 했다(`package.json`의 `appx.languages`). 그래서 Store 등록 정보도 한국어 하나만 쓰면 된다.

## 0. 제출 전 준비

| 할 일 | 어디서 | 상태 |
|---|---|---|
| Product identity 값 3개를 `build/store.json`에 넣기 | Partner Center > 제품 관리 > 제품 ID | 완료 (Store ID 9MSPQDDHRG27) |
| `.appx` 만들기 | GitHub > Actions > "Windows Store 패키지" > Run workflow (또는 Windows PC에서 `npm run dist:store`) | 완료 (0.3.0 게시, 2026-11-24) |
| 개인정보처리방침 공유 사이트에 배포 | `cd app/share && npm run deploy` | 완료 |

## 1. 가격 및 사용 가능 여부

- **시장:** 모든 시장(기본값). 한국에서만 내려면 "대한민국"만 고른다.
- **가격:** 무료
- **표시 여부:** 공개 (Store에서 검색 가능)

## 2. 속성

- **범주:** 생산성 (Productivity)
- **개인 정보를 수집·전송하는가:** 예. 이용자가 공유 링크를 켠 기록을 서버에 올리므로 "예"로 하고 아래 개인정보처리방침 주소를 적는다.
- **개인정보처리방침 URL:** `https://grusoop-share.pages.dev/privacy`
- **웹 사이트:** 홈페이지의 Grusoop 페이지 주소 (정해지면)
- **지원 연락처:** `swahn@doitlab.dev`
- **시스템 요구 사항:** 메모리 4GB 이상 권장, 인터넷 연결 필요
- **제품 기능 선언:** 해당 없음

## 3. 연령 등급 (IARC 설문)

설문은 사실대로 답하면 된다. Grusoop에 해당하는 항목은 아래와 같다.

- **앱 종류:** 생산성/유틸리티. 게임이 아니다.
- **폭력, 성적 내용, 약물, 도박 등 콘텐츠:** 모두 "아니요"
- **사용자끼리 대화하거나 콘텐츠를 주고받는가:** "예". 공유 링크로 이용자가 만든 결과를 다른 사람이 볼 수 있다. 다만 앱 안에서 다른 이용자와 대화하는 기능은 없다.
- **위치를 공유하는가:** 아니요
- **디지털 상품 구매가 있는가:** 아니요

결과는 보통 "3세 이상" 또는 "12세 이상" 정도로 나온다.

## 4. Store 등록 정보 (한국어)

### 제품 이름

```
Grusoop
```

### 설명 (최대 10,000자)

```
Grusoop은 이미 쓰고 있는 AI 코딩 도구들을 한 화면에 모아, 여러 AI가 함께 토론하고 문서를 리뷰하게 하는 데스크톱 앱입니다. 기획자, PM, 개발자가 한 AI의 답만 믿지 않고 여러 관점을 비교해 결정할 수 있게 돕습니다.

■ 아이디어 토론
주제를 던지면 AI들이 라운드를 돌며 의견을 내고 서로 반박합니다. 참가자마다 사용자·개발자·사업 같은 관점을 줄 수 있고, 마지막에 사회자 AI가 추천안, 합의점, 의견이 갈린 부분, 다음 할 일을 정리합니다. 결론이 아쉬우면 무엇이 부족했는지 적고 토론을 이어 갈 수 있고, 결론을 바탕으로 기획서 초안도 만듭니다.

■ 문서 리뷰
기획서, 정책 문서, 보고서를 올리면 리뷰어 AI들이 동시에 검토합니다. 여러 리뷰어가 같은 곳을 짚은 의견은 '공통 지적'으로 묶어 보여 줍니다. 반영할 의견만 고르면 수정 담당 AI가 문서를 고치고, 원본과 바뀐 곳을 나란히 비교할 수 있습니다. 수정본에 코멘트를 달아 그 부분만 다시 고치게 할 수도 있습니다.
지원 형식: DOCX, PDF, PPTX, XLSX, HWPX, Markdown

■ CLI 채팅
AI와 채팅하며 작업 폴더 안에 문서를 만들고 고칩니다. 같은 대화를 앱 안 터미널로 이어서 쓸 수도 있습니다.

■ 결과 공유
토론 결론이나 리뷰 결과를 링크 하나로 공유합니다. 받는 사람은 로그인 없이 웹 브라우저에서 읽기 전용으로 봅니다. 공유를 끄면 서버에서 바로 지워집니다.

■ 내 PC에서 동작
계정이나 로그인이 필요 없습니다. 기록은 이 PC에만 저장되고, AI에 보내는 내용은 PC에 설치된 AI 프로그램이 각 AI 회사로 직접 보냅니다.

■ 시작하기 전에
Grusoop은 AI 모델을 직접 제공하지 않습니다. PC에 아래 AI 명령줄 도구 중 하나 이상을 설치하고 로그인해야 합니다. 앱의 시작 안내가 설치 방법을 알려 줍니다.
- Claude Code, Codex, Gemini CLI, Antigravity, OpenCode 등
- OpenCode는 계정 없이 무료 모델로 바로 써 볼 수 있습니다.
각 AI의 사용량과 요금은 해당 서비스의 요금제를 따릅니다.

Claude, Codex, Gemini, Antigravity, OpenCode는 각 회사의 상표이며, Grusoop은 이들 회사와 제휴하거나 보증을 받은 제품이 아닙니다.
```

### 짧은 설명 (선택, 최대 1,000자)

```
여러 AI에게 같은 주제를 토론시키고, 기획 문서를 함께 리뷰하게 하세요. 이미 설치한 Claude Code, Codex, Gemini CLI 같은 AI 도구를 한곳에 모아 의견을 비교하고, 고른 의견만 문서에 반영합니다.
```

### 제품 기능 (최대 20개, 하나에 200자까지. 글머리 기호는 넣지 않는다)

```
여러 AI가 라운드를 돌며 토론하고 사회자 AI가 결론을 정리
참가자마다 사용자·개발자·사업 등 관점 지정
추천안, 합의점, 의견이 갈린 부분, 다음 할 일을 한눈에
결론을 바탕으로 기획서 초안 작성
리뷰어 AI 여러 명이 문서를 동시에 검토
반영할 의견만 골라 문서 수정, 원본과 바뀐 곳 비교
DOCX, PDF, PPTX, XLSX, HWPX, Markdown 문서 지원
CLI 채팅으로 작업 폴더 안 문서 만들기와 고치기
결과를 로그인 없이 보는 읽기 전용 링크로 공유
계정 없이 쓰고 기록은 이 PC에만 저장
```

### 이번 버전의 새로운 기능

```
그루숲 0.5.0

새로워진 점
• 새 화면: 홈에서 하고 싶은 말을 적고 방식을 고르면 바로 시작합니다. 리뷰 의견은 문서 옆 여백에, 가리키는 문장과 함께 보입니다.
• 아이디어 여러 개 고르기: 함께 발굴하기에서 나온 아이디어를 여러 개 골라 토론으로 넘기거나 Markdown 문서로 내보냅니다.
• 고친 파일 확인: Word 등에서 직접 고친 파일을 올리면, 의견을 낸 AI가 하나씩 해결됐는지 다시 봅니다.
• 지난 결정과 대조: 의사결정 로그에서 확정·보류·폐기로 정한 것을 골라 새 토론과 리뷰에 함께 넘깁니다.
• 엇갈린 의견: 서로 부딪치는 리뷰 의견을 나란히 보고 한쪽·둘 다·짧은 토론 중에서 정합니다.
• 모의실험: 있을 법한 상황을 AI마다 따로 판정하게 해, 답이 갈리는 모호한 문장을 찾습니다.
• CLI 업데이트: Claude Code·Codex·OpenCode의 새 버전을 알려 주고, 원하면 자동으로 업데이트합니다.
• 앱에서 로그인: Claude·Codex·Antigravity·OpenCode에 터미널을 열지 않고 로그인합니다.

다듬은 점
• Claude 모델 목록을 CLI에서 받아 새 모델이 바로 보입니다.
• 앱 새 버전 알림이 더 빨리 뜹니다.
• 시작 화면의 참고자료를 한곳에 모았습니다.
• 쓰지 않는 파일을 빼 설치 용량을 줄였습니다.
• 일부 PDF를 처음 올릴 때 읽지 못하던 문제를 고쳤습니다.
```

### 스크린샷 (데스크톱, 1920×1080 PNG)

**`store/promo/`의 홍보용 이미지를 순서대로 올리고** 설명(최대 200자)을 붙인다. 홍보용 이미지는 `store/screenshots/`의 앱 화면 위에 제목과 로고를 얹은 것이다.
이미지 안의 문구를 바꾸려면 `store/make-promo.mjs`의 `SHOTS`를 고치고 `npx electron store/make-promo.mjs`(app/desktop에서)를 실행한다. 앱 화면을 다시 찍었다면 `screenshots/`의 파일을 같은 이름으로 바꾼 뒤 같은 명령을 실행한다.

| 파일 | 설명 |
|---|---|
| `01-홈.png` | 연결된 AI를 확인하고 아이디어 발굴, 토론, 문서 검토, 작업실을 바로 시작합니다. |
| `02-토론결론.png` | 사회자 AI가 추천안, 합의점, 의견이 갈린 부분, 다음 할 일을 정리합니다. |
| `03-토론진행.png` | 페르소나와 관점을 맡은 AI들이 차례로 의견을 내고 서로 반박합니다. |
| `04-아이디어발굴.png` | 무엇이든 던지면 AI들이 단톡방처럼 주고받다가, 방향이 갈리면 물어봅니다. |
| `05-리뷰의견.png` | 리뷰어 AI들이 낸 의견 중 반영할 것만 고릅니다. |
| `06-작업실수정.png` | 원본은 그대로 두고 Word·PPT·Excel 사본을 원래 형식대로 고칩니다. |
| `07-공유링크.png` | 결과를 링크로 공유하면 받는 사람은 로그인 없이 보고 의견을 남깁니다. |
| `08-리뷰반영확인.png` | 같은 리뷰어들이 수정본을 다시 보고 의견이 해결됐는지 알려 줍니다. |
| `09-의사결정로그.png` | 끝난 토론의 추천안과 할 일을 모아 보고 확정·보류·폐기와 메모를 남깁니다. |
| `10-이어하기프로젝트.png` | 기록을 프로젝트로 묶고 본문까지 검색합니다. 멈춘 작업은 홈에서 바로 이어 갑니다. |

- 화면은 시연용 예시 데이터로 찍었다(0.4.1, Mac 2880×1800 캡처를 1920 폭으로 줄임. 04는 0.4.3 채팅형, 08~10은 0.4.4). 원본은 드라이브 `Grusoop/homepage-screenshots/0.4.1-2880/`, `0.4.3-2880/`에 있다. 회사 자료는 들어 있지 않다.
- Mac에서 찍어서 단축키가 ⌘로 보인다. Windows에서 같은 화면을 찍어 바꿔도 된다. 기준은 PNG, 1366×768 이상이다. 1920×1080을 권장한다.

### 검색어 (최대 7개, 6개 이하를 권장)

```
AI 토론
문서 리뷰
기획서
멀티 에이전트
AI CLI
생산성
```

### 저작권

```
© 2026 Doitlab
```

### Store 로고 (선택)

`store/logos/`의 파일을 칸에 맞춰 올린다 (`make-icons.mjs`가 앱 아이콘과 함께 만든다).

| 칸 | 파일 |
|---|---|
| 9:16 포스터 아트 (1440×2160) | `poster-1440x2160.png` |
| 1:1 박스 아트 (2160×2160) | `box-2160x2160.png` |
| 1:1 앱 타일 아이콘 300×300 | `tile-300x300.png` |
| 1:1 150×150 | `tile-150x150.png` |
| 1:1 71×71 | `tile-71x71.png` |

Xbox에 내지 않으므로 포스터·박스 아트는 꼭 필요하지는 않지만, Windows Store도 검색 결과나 추천 영역에 이 이미지를 쓰므로 넣어 두는 편이 낫다.

## 5. 패키지

- GitHub Actions의 "Windows Store 패키지"를 실행하고(Actions 탭 > Run workflow), 끝나면 Artifacts의 `grusoop-store-appx`를 받는다. 안의 `Grusoop-<버전>-store-x64.appx`와 `-store-arm64.appx`를 둘 다 올린다. Windows PC에서 `npm run dist:store`로 만들어도 결과는 같다.
- 패키지 버전은 `package.json`의 `version`을 따른다. 다시 제출할 때마다 버전을 올린다. Store는 같은 버전을 다시 받지 않는다.

## 6. 인증 참고 사항 (Notes for certification)

심사자는 AI 도구에 로그인된 계정이 없다. 그래서 무료로 바로 시험해 볼 방법을 영어로 적어 준다.

```
Grusoop is a desktop front end for AI command-line tools that the user installs and signs in to separately (Claude Code, Codex, Gemini CLI, OpenCode and others). The app itself does not include an AI model and does not require an account.

How to test without any paid account:
1. Install Node.js LTS from https://nodejs.org, then run in a terminal:  npm install -g opencode-ai
2. Start Grusoop. The first-run guide detects OpenCode (or click "AI 다시 찾기" in Settings > AI 에이전트).
3. Click "새 토론" (New debate), enter any topic, pick OpenCode with a free model for two or more seats, and start. The participants answer in turn and a summary is produced.
4. "새 문서 리뷰" (New document review) accepts a .docx/.pdf/.md file and works the same way.

Without any AI tool installed, the app opens normally and shows a guide with links to each tool's official installation page. The Store version never downloads or installs other programs itself.

The UI is Korean only.
```

### 전체 권한(runFullTrust)을 쓰는 이유

`app/desktop/README.md`의 "제출할 때 적는 설명 (runFullTrust)" 문구를 붙여 넣는다.
