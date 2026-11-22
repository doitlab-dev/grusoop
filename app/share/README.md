# Grusoop 공유 링크 서버

토론·리뷰 결과를 **로그인 없이 링크로** 보여 주는 서버입니다. Cloudflare Pages(보기 화면) + Pages Functions(API) + KV(기록 저장)를 씁니다. 무료 요금제로 충분합니다.

## 구조

| 경로 | 하는 일 |
|---|---|
| `/s/<토큰>` | 보기 화면 (`app/web/share/index.html`을 빌드한 것). 읽기 전용 |
| `GET /api/shares/<토큰>` | 누구나: 공유한 내용. 링크가 닫혀 있으면 404 |
| `POST /api/shares` | 새 링크 만들기 → `{ token, key }` |
| `PUT /api/shares/<토큰>` | 수정 키: 내용 바꾸기, 닫힌 링크 다시 열기 |
| `DELETE /api/shares/<토큰>` | 수정 키: 링크 닫기 (`?forget=1`이면 주소도 버림) |

- 수정 키는 공유한 사람 PC의 `~/.ai-council/shares.json`에만 있고, 서버에는 SHA-256 해시만 저장합니다.
- 앱의 공유 창에서 **나만**을 고르면 서버에 올라간 내용이 지워집니다. 다시 **링크가 있는 모든 사용자**로 바꾸면 같은 주소로 다시 열립니다.
- 앱에서 기록을 지우면 링크도 함께 닫힙니다.
- 한 번에 올릴 수 있는 기록은 5MB까지입니다.

## 처음 배포하기

```bash
cd app/share
npm install
npx wrangler login                          # 브라우저에서 Cloudflare 계정으로 로그인
npx wrangler kv namespace create SHARES     # 나온 id를 wrangler.toml의 KV_NAMESPACE_ID 자리에 넣는다
npx wrangler pages project create grusoop-share --production-branch main
npm run deploy                              # 보기 화면을 빌드하고 올린다
```

- 주소는 `https://grusoop-share.pages.dev`가 됩니다. 이름이 이미 쓰이고 있어 다른 이름으로 만들었다면 `app/server/src/share.mjs`의 `SHARE_URL` 기본값을 그 주소로 바꾸세요.
- 개인 도메인(예: `share.example.com`)은 Cloudflare 대시보드의 Pages 프로젝트 > Custom domains에서 연결하고, 같은 방법으로 `SHARE_URL`을 바꿉니다.
- 처음 배포한 뒤로는 `npm run deploy`만 하면 됩니다. `app/web`의 화면 코드(`Views.tsx` 등)를 바꿨을 때도 다시 배포하세요.

## 로컬에서 시험하기

```bash
cd app/share && npm run dev                                   # http://localhost:8788 (KV는 이 PC에만 저장)
cd app/server && GRUSOOP_SHARE_URL=http://localhost:8788 node src/index.mjs
```

## 악용 대비

링크 만들기(`POST`)는 누구나 부를 수 있습니다. 한 번에 5MB까지만 받고, 검색엔진에는 노출되지 않게(`noindex`) 해 두었습니다. 이상한 요청이 많아지면 Cloudflare 대시보드 > Security > WAF > Rate limiting rules에서 `/api/shares`에 IP별 요청 한도를 거세요.
