# ⚠️ 이 폴더는 지우지 마세요

이름은 `build`이지만 **빌드 결과물이 아니라 앱을 만들 때 쓰는 원본 자료**입니다.

- `icon.png` — 앱 아이콘
- `entitlements.mac.plist` — Mac 서명·공증에 필요한 권한 설정
- `store.json` — Microsoft Store 제품 정보
- `appx/` — Store 타일·로고 이미지

지우면 Mac 서명과 Store 패키지 빌드가 실패합니다.

디스크 용량을 확보하려면 대신 아래를 지우세요.

- `app/desktop/release/` — 진짜 빌드 결과물 (설치 파일은 구글 드라이브 `Grusoop/release-builds`에 보관)
- `app/*/node_modules/` — `npm ci`로 언제든 다시 설치됩니다
