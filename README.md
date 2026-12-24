# Grusoop

**여러 AI가 함께 토론하고, 문서를 함께 리뷰합니다.**

Grusoop(그루숲)은 이미 쓰고 있는 AI 코딩 도구들(Claude Code, Codex, Gemini CLI, Antigravity, OpenCode 등)을 한 화면에 모아, 서로의 의견을 듣고 결론을 내게 하는 데스크톱 앱입니다. 한 사람, 한 AI의 생각 한 그루가 모여 생각의 숲을 이룬다는 뜻입니다.

![토론 결론 화면](app/desktop/store/screenshots/02-토론결론.png)

## 할 수 있는 것

- **아이디어 토론:** 주제를 던지면 여러 AI가 각자 다른 관점(사업, 사용자, 개발, 반대 의견)으로 라운드를 돌며 토론합니다. 끝나면 사회자 AI가 추천안, 합의점, 의견이 갈린 부분, 다음 할 일을 정리합니다.
- **문서 리뷰:** 기획서나 정책 문서(DOCX, PDF, PPTX, XLSX, HWPX, Markdown)를 올리면 리뷰어 AI들이 동시에 검토합니다. 반영할 의견만 고르면 수정본을 만들고, 원본과 바뀐 곳을 나란히 비교합니다.
- **CLI 채팅:** 각 AI의 CLI를 앱 안에서 채팅이나 터미널로 열고, 작업 폴더 안에서 문서를 만들고 고칩니다.
- **결과 공유:** 토론 결론이나 리뷰 결과를 링크로 공유하면 받는 사람은 로그인 없이 브라우저에서 읽기 전용으로 봅니다.

## 내려받기

[두잇랩 홈페이지](https://doitlab.dev)에서 받습니다.

- **Mac:** Apple 칩(arm64)과 Intel(x64) dmg. Developer ID로 서명·공증되어 있고, 새 버전이 나오면 앱이 알려 주고 스스로 업데이트합니다.
- **Windows:** 서명된 설치 파일(x64, ARM). 새 버전이 나오면 앱이 알려 주고 스스로 업데이트합니다. 예전에 Microsoft Store에서 받은 앱은 0.4.5에서 더 업데이트되지 않으니, 홈페이지에서 새로 받아 주세요.

앱을 쓰려면 AI CLI가 하나 이상 설치되어 로그인되어 있어야 합니다. 처음 실행하면 설치된 AI를 찾아 주고, 없으면 설치 방법을 안내합니다. OpenCode는 계정 없이 무료 모델로 써 볼 수 있습니다.

## 개인정보

계정과 로그인이 없습니다. 기록은 내 PC(`~/.ai-council`)에만 저장되고, AI에 보내는 내용은 PC에 설치된 AI CLI가 각 AI 회사로 직접 보냅니다. 직접 "링크가 있는 모든 사용자"로 공유한 결과만 공유 서버에 올라가고, 공유를 끄면 지워집니다. 자세한 내용은 [개인정보처리방침](https://grusoop-share.pages.dev/privacy)을 보세요.

## 구조

| 폴더 | 내용 |
|---|---|
| `app/web` | 화면 (React, Vite) |
| `app/server` | 로컬 서버 (Express). AI CLI 실행, 기록 저장, 문서 변환 |
| `app/desktop` | Mac·Windows 앱 (Electron). 서명, Microsoft Store 패키지, 자동 업데이트 |
| `app/share` | 공유 링크 서버 (Cloudflare Pages + Functions + KV) |
| `design` | 지원하는 AI 목록(`agent-catalog.json`), 로고 |

## 직접 실행하기

Node.js 20 이상이 필요합니다.

```bash
# 브라우저로 실행 (http://127.0.0.1:8787, 터미널에 나온 ?t= 토큰이 붙은 주소로 연다)
./app/start.sh

# 데스크톱 앱으로 실행
cd app/web && npm install && npm run build
cd ../server && npm install
cd ../desktop && npm install && npm start
```

설치 파일 만들기, 서명, Microsoft Store 패키지는 [`app/desktop/README.md`](app/desktop/README.md)를, 공유 서버 배포는 [`app/share/README.md`](app/share/README.md)를 보세요.

## 이 저장소에 대해

이 저장소에는 배포한 버전의 소스가 올라옵니다. 개발은 별도 저장소에서 하고, 새 버전을 낼 때마다 그 버전의 소스를 한 커밋으로 올립니다. 버그 제보와 제안은 Issues에 남겨 주세요.

## 상표

Claude, Claude Code, Codex, ChatGPT, Gemini, Antigravity, OpenCode를 비롯해 이 저장소에 나오는 AI 서비스 이름과 로고(`design/agent-icons/`, `app/web/public/agent-icons/`)는 각 회사의 상표입니다. Grusoop은 이들 회사와 제휴하거나 보증을 받은 제품이 아니며, 이름과 로고는 어떤 AI 도구와 연결되는지 보여 주는 용도로만 씁니다. 이 로고들은 아래 MIT 라이선스에 포함되지 않습니다.

화면 테마 중 Catppuccin, GitHub, Gruvbox, Rosé Pine, Solarized, Tokyo Night, VS Code Light+는 같은 이름의 공개 테마에서 색을 빌려 그루숲 화면에 맞게 조정한 것입니다. 원래 테마를 만든 분들과는 관련이 없습니다.

## 라이선스

[MIT](LICENSE) © Doitlab
