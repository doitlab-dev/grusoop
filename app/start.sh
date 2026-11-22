#!/bin/bash
# Grusoop 프로토타입 실행: 처음이면 설치·빌드하고, 로컬 서버를 띄운 뒤 브라우저를 연다.
set -e
cd "$(dirname "$0")"

[ -d server/node_modules ] || (cd server && npm install)
[ -d web/node_modules ] || (cd web && npm install)
[ -f web/dist/index.html ] || (cd web && npm run build)

URL=http://127.0.0.1:8787
(sleep 1.5 && open "$URL") &
echo "Grusoop: $URL  (끄려면 Ctrl+C)"
cd server && node src/index.mjs
