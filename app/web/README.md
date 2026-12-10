# Grusoop 화면 (app/web)

React + Vite로 만든 Grusoop 화면입니다. 로컬 서버(`app/server`)가 빌드 결과(`dist/`)를 보여 주고, 데스크톱 앱(`app/desktop`)도 같은 화면을 씁니다.

```bash
npm install
npm run dev          # 개발 서버 (API는 http://127.0.0.1:8787의 로컬 서버로 보낸다. 로컬 서버는 app/server에서 `npm run dev`로 띄우면 API 토큰 검사가 꺼진다)
npm run build        # dist/ (앱 화면)
npm run build:share  # ../share/dist (공유 링크 보기 화면과 개인정보처리방침)
```
