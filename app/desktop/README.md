# Grusoop 데스크톱 앱

브라우저로 쓰던 Grusoop(app/web 화면 + app/server)을 Mac·Windows 앱으로 묶은 것입니다. 앱을 켜면 앱 안에서 로컬 서버가 뜨고, 그 화면이 앱 창에 열립니다.

## 설치 안내

| PC | 받을 파일 |
|---|---|
| Mac (M1 이후, Apple 칩) | `Grusoop-<버전>-mac-arm64.dmg` |
| Mac (Intel 칩) | `Grusoop-<버전>-mac-x64.dmg` |
| Windows | Microsoft Store. 홈페이지 직접 배포로 바꾸는 중이며, 설치 파일은 `Grusoop-<버전>-windows-x64.exe` (ARM PC는 `-arm64.exe`) |

Mac 칩 종류는 화면 왼쪽 위 Apple 메뉴 → "이 Mac에 관하여"의 "칩" 또는 "프로세서" 항목에서 볼 수 있습니다.

- **Mac:** dmg를 열어 Grusoop을 응용 프로그램 폴더로 끌어다 놓습니다. 서명·공증하지 않은 시험용 dmg는 처음 열 때 "확인되지 않은 개발자" 경고가 뜹니다. 이때는 시스템 설정 → 개인정보 보호 및 보안 → 아래쪽의 "그래도 열기"를 누릅니다.
- **Windows (설치 파일, 시험 중):** `.exe`를 실행하면 설치됩니다. Doitlab 이름으로 서명되어 있지만, 다운로드 평판이 쌓일 때까지는 "Windows의 PC 보호" 창이 뜰 수 있습니다.

## AI 연결

앱은 이 PC에 설치되어 로그인된 AI 프로그램을 찾아 씁니다. 하나 이상 있어야 합니다.

- Claude(Claude Code), Codex(ChatGPT), Antigravity(Gemini), OpenCode(무료 모델)
- 앱의 "AI 에이전트" 화면에서 설치 상태를 보고, 연결 테스트를 할 수 있습니다.

## 만들기 (개발자용)

```
cd app/desktop
npm install
npm start            # 개발 중 실행 (app/web/dist를 먼저 빌드해 둘 것)
npm run dist:mac     # Mac용 dmg 2개 (Apple 칩, Intel). Developer ID 서명 + 공증
npm run dist:mac:unsigned   # 서명 없는 시험용 dmg
npm run dist:win     # 서명된 Windows 설치 파일 2개 (x64, ARM). Mac에서 만든다. brew install jsign과 키체인의 doitlab-code-signing 필요
npm run dist:store   # Microsoft Store 제출용 MSIX (Windows에서만)
```

결과물은 `app/desktop/release/` 아래 OS별 폴더에 생깁니다: `mac/`(dmg, 자동 업데이트용 zip), `windows/`(시험용 zip), `store/`(Store 제출용 appx).

- 기록, 연결 테스트 결과, 진행 중인 작업은 브라우저 버전과 같은 `~/.ai-council` 폴더에 저장됩니다.
- 앱은 8787 포트를 씁니다. 이미 쓰이고 있으면(터미널로 띄운 Grusoop 등) 빈 포트로 뜨는데, 이때도 앱은 그대로 쓸 수 있습니다.

## Mac 서명·공증

`npm run dist:mac`은 Developer ID로 서명하고 Apple 공증을 받은 dmg를 만듭니다. 공증을 받으면 처음 열 때 경고가 뜨지 않습니다. 준비물이 없으면 무엇이 빠졌는지 알려 주고 멈춥니다.

1. **Apple Developer Program**에 가입합니다 (연 99달러).
2. **Developer ID Application 인증서**를 키체인에 설치합니다. Xcode → Settings → Accounts → Manage Certificates → `+` → "Developer ID Application"을 고르면 바로 설치됩니다. developer.apple.com의 Certificates 화면에서 만들어 받아도 됩니다.
3. **공증용 자격 증명**을 키체인에 저장합니다. 앱 암호는 account.apple.com → 로그인 및 보안 → 앱 암호에서 만들고, 팀 ID는 developer.apple.com → Membership details에 있습니다.
   ```
   xcrun notarytool store-credentials grusoop-notary --apple-id <Apple ID> --team-id <팀 ID> --password <앱 암호>
   ```
   다른 이름을 쓰려면 `APPLE_KEYCHAIN_PROFILE`을 지정합니다. 환경 변수(`APPLE_ID`·`APPLE_APP_SPECIFIC_PASSWORD`·`APPLE_TEAM_ID`, 또는 App Store Connect API 키 `APPLE_API_KEY`·`APPLE_API_KEY_ID`·`APPLE_API_ISSUER`)로 넘겨도 됩니다.
4. `npm run dist:mac`을 실행합니다. 공증은 보통 몇 분 걸립니다.

- 서명할 때는 Hardened Runtime과 `build/entitlements.mac.plist`(Electron JIT, 앱 안 터미널의 네이티브 모듈)를 씁니다.
- 새로 낼 때마다 `package.json`의 `version`을 올립니다.
- 앱뿐 아니라 dmg 파일도 서명하고 공증 표시를 붙입니다. 마지막에 `spctl`이 dmg마다 `accepted`, `Notarized Developer ID`를 보여 주면 성공입니다.
- 서명할 파일이 많아 두 아키텍처를 합쳐 30분 안팎 걸립니다.

## 앱 자동 업데이트 (Mac, Windows 설치본)

- 앱이 켜질 때, 한 시간마다, 그리고 다른 앱을 쓰다 돌아왔을 때 `https://download.doitlab.dev/grusoop/mac/latest-mac.yml`(Windows는 `grusoop/windows/latest.yml`)을 확인합니다(`updater.mjs`, `electron-updater`). 새 버전이 있으면 오른쪽 아래 팝업이 뜹니다. **업데이트**를 누르면 받고, 다 받으면 **다시 시작**을 묻습니다. 설정 > 알림·업데이트에서 직접 확인할 수도 있습니다.
- AI가 일하는 중이면 두 가지 중에서 고르게 합니다.
  - **끝나면 다시 시작:** 작업이 다 끝나면 저절로 다시 시작합니다.
  - **지금 다시 시작:** 바로 다시 시작합니다. 서버가 진행 중인 작업과 보던 화면, 창 위치를 `~/.ai-council/restart.json`에 적어 둡니다. 새 버전이 켜지면 그 작업들을 저절로 이어 가고(토론·리뷰는 답하던 AI의 차례부터, 채팅은 답을 다시 받음) 보던 화면을 엽니다.
- `npm run dist:mac`이 dmg와 함께 업데이트용 zip, `latest-mac.yml`을 만듭니다. `npm run publish`가 이 파일들을 `grusoop/mac/`에 올립니다. `latest-mac.yml`은 맨 마지막에 바꿉니다.
- Mac 자동 업데이트는 새 버전이 같은 Developer ID로 서명되어 있어야 받아들입니다. 서명 없이 만든 앱(`dist:mac:unsigned`)은 업데이트되지 않습니다.
- Windows는 `npm run dist:win`이 서명된 설치 파일(x64·arm64)과 `latest.yml`을 만들고, `npm run publish -- --windows`가 `grusoop/windows/`에 올립니다. 앱은 게시자가 Doitlab으로 서명된 파일만 설치합니다.
- Microsoft Store 설치본, 개발 중 실행(`npm start`)에서는 꺼집니다.
- 시험할 때는 `GRUSOOP_UPDATE_URL=<다른 주소>`로 업데이트를 받을 곳을 바꿀 수 있습니다.

## Microsoft Store (Windows)

제출 화면에 붙여 넣을 설명, 스크린샷, 연령 등급, 심사자 안내는 [`store/README.md`](store/README.md)에 있습니다.

Windows는 Microsoft Store로 배포합니다. Store가 패키지에 서명하므로 코드 서명 인증서를 따로 살 필요가 없습니다.

1. Partner Center에서 **MSIX or PWA app**으로 "Grusoop" 이름을 예약합니다.
2. **Product management → Product identity**의 세 값을 `build/store.json`에 넣습니다.
   - `Package/Identity/Name` → `identityName`
   - `Package/Identity/Publisher` → `publisher` (`CN=`으로 시작)
   - `Package/Properties/PublisherDisplayName` → `publisherDisplayName`
3. Windows PC에서 `npm run dist:store` → `release/store/Grusoop-<버전>-store-x64.appx`, `-arm64.appx`를 Partner Center의 Packages에 올립니다.
4. 게시되면 홈페이지 링크를 갱신합니다: `npm run publish -- --windows-store https://apps.microsoft.com/detail/<Store ID>`

- Store 타일 이미지는 `build/appx/`에 있습니다 (`build/icon.png`에서 만든 것).
- Store 버전(`process.windowsStore`)은 앱에서 AI를 직접 설치하지 않고 공식 설치 안내를 엽니다. 패키지 앱이 실행한 npm은 설치 위치가 앱 전용 공간으로 바뀔 수 있고, Store 정책도 앱이 다른 프로그램을 설치하는 것을 막기 때문입니다.

### 제출할 때 적는 설명 (runFullTrust)

Store는 전체 권한(`runFullTrust`)을 쓰는 이유를 묻습니다. 아래 문구를 그대로 쓰면 됩니다.

> Grusoop runs AI command-line tools that the user has already installed and signed in to on their PC (such as Claude Code, Codex and Gemini CLI), lets them discuss a topic and review documents together, and shows their output. It needs to start these user-installed programs as child processes, open an interactive terminal (ConPTY) for them in the app, and read and write documents in a work folder the user chooses. These require full trust. The app does not download or install executable code itself; it links to each tool's official installation page.

### 시험할 때 볼 것

- 앱이 뜨고, 설치된 AI(claude, codex 등)를 찾는지
- 토론을 시작했다가 **중지**하면 작업 관리자에서 claude/codex 프로세스가 사라지는지
- CLI 채팅의 **앱 안 터미널**이 열리고 입력이 되는지
- CLI 채팅의 **터미널 앱으로 열기**가 새 창에서 작업 폴더로 열리는지
- 설정의 **폴더 고르기** 창이 뜨는지
- 결과 **공유 링크**가 만들어지고 브라우저에서 열리는지
