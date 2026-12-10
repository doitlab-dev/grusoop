#!/bin/bash
# Grusoop 프로토타입 실행: 처음이면 설치·빌드하고, 로컬 서버를 띄운 뒤 브라우저를 연다.
set -e
cd "$(dirname "$0")"

[ -d server/node_modules ] || (cd server && npm install)
[ -d web/node_modules ] || (cd web && npm install)
[ -f web/dist/index.html ] || (cd web && npm run build)

# 로컬 API 토큰: 이 주소로 연 화면만 서버를 부를 수 있다
export GRUSOOP_API_TOKEN=$(openssl rand -hex 24)
URL="http://127.0.0.1:8787/?t=$GRUSOOP_API_TOKEN"
(sleep 1.5 && open "$URL") &
echo "Grusoop: $URL  (끄려면 Ctrl+C)"
cd server && node src/index.mjs
