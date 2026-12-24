// Store 홍보용 스크린샷 만들기: screenshots/의 앱 화면 위에 제목을 얹어 promo/에 1920×1080 PNG로 저장한다.
//   cd app/desktop && npx electron store/make-promo.mjs
// 문구를 바꾸려면 아래 SHOTS를 고치고 다시 실행한다. 원본 캡처(screenshots/)는 건드리지 않는다.
import { app, BrowserWindow } from 'electron';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = [
  ['01-홈', '쓰고 있는 AI들을 한곳에', '이미 설치한 Claude, Codex, Gemini, Antigravity를 찾아 바로 발굴·토론·검토를 시작해요'],
  ['02-토론결론', '여러 AI의 토론, 결론은 한눈에', '추천안, 합의점, 의견이 갈린 부분, 다음 할 일까지 사회자 AI가 정리해요'],
  ['03-토론진행', '관점이 다른 AI들이 서로 반박해요', '페르소나와 관점을 맡은 AI들이 라운드를 돌며 의견을 주고받아요'],
  ['04-아이디어발굴', '단톡방처럼 가볍게 아이디어를', '무엇이든 던지면 AI들이 서로 주고받다가, 방향이 갈리면 물어봐요'],
  ['05-리뷰의견', '리뷰어 AI 여럿이 문서를 동시에 검토', '같은 곳을 짚은 의견은 묶어서 보여 주고, 반영할 의견만 골라요'],
  ['06-작업실수정', 'Word·PPT·Excel 원본 형식 그대로 수정', '원본은 그대로 두고 사본을 고쳐요. 작업실에서 채팅하며 이어서 다듬어요'],
  ['07-공유링크', '결과는 링크 하나로 공유', '받는 사람은 로그인 없이 브라우저에서 보고 의견도 남겨요'],
  ['08-리뷰반영확인', '고친 문서, 반영됐는지 다시 확인', '같은 리뷰어들이 수정본을 다시 보고 해결·일부 반영·미해결로 알려 줘요'],
  ['09-의사결정로그', '토론 결론을 의사결정 로그로', '추천안과 할 일을 모아 보고 확정·보류·폐기와 메모를 남겨요'],
  ['10-이어하기프로젝트', '프로젝트로 묶고 이어서 하기', '기록을 프로젝트로 묶고 본문까지 검색해요. 멈춘 작업은 홈에서 바로 이어 가요'],
];

const brand = path.join(here, '..', '..', '..', 'design', 'brand');
const png = (f) => `data:image/png;base64,${readFileSync(path.join(brand, f)).toString('base64')}`;
const lockup = `<div style="display:flex;align-items:center;gap:16px"><img src="${png('grusoop-character.png')}" style="width:64px;height:64px;padding:5px;border-radius:15px;background:#05291d;display:block"><span style="width:212px;height:38px;background:#05291d;-webkit-mask:url(${png('grusoop-word.png')}) no-repeat left center/contain"></span></div>`;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const page = (img, title, sub) => `<!doctype html><html><head><meta charset="utf-8"><style>
* { margin: 0; box-sizing: border-box; }
html, body { width: 1920px; height: 1080px; overflow: hidden; }
body {
  font-family: 'Apple SD Gothic Neo', 'Pretendard', sans-serif;
  background: radial-gradient(1200px 700px at 15% 0%, #f3fbe6 0%, transparent 60%),
              radial-gradient(1100px 800px at 100% 10%, #dff3e6 0%, transparent 60%),
              #eaf5ec;
  color: #043c1d;
  position: relative;
}
.brand { position: absolute; top: 52px; left: 72px; }
.head { position: absolute; top: 92px; left: 0; right: 0; text-align: center; }
h1 { font-size: 76px; font-weight: 800; letter-spacing: -2.5px; line-height: 1.15; }
p { margin-top: 22px; font-size: 32px; font-weight: 500; color: #3d6b50; letter-spacing: -0.6px; }
.shot { position: absolute; left: 50%; top: 310px; width: 1520px; transform: translateX(-50%);
  border-radius: 22px; overflow: hidden; background: #fff;
  box-shadow: 0 0 0 1px rgba(4, 60, 29, 0.08), 0 30px 80px rgba(4, 60, 29, 0.22); }
.shot img { display: block; width: 100%; }
</style></head><body>
<div class="brand">${lockup}</div>
<div class="head"><h1>${esc(title)}</h1><p>${esc(sub)}</p></div>
<div class="shot"><img src="data:image/png;base64,${img}"></div>
</body></html>`;

app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.whenReady().then(async () => {
  const out = path.join(here, 'promo');
  mkdirSync(out, { recursive: true });
  const win = new BrowserWindow({ width: 1920, height: 1080, show: false, useContentSize: true, webPreferences: { offscreen: true } });
  for (const [name, title, sub] of SHOTS) {
    const img = readFileSync(path.join(here, 'screenshots', `${name}.png`)).toString('base64');
    await win.loadURL(`data:text/html;charset=utf-8;base64,${Buffer.from(page(img, title, sub)).toString('base64')}`);
    await new Promise((r) => setTimeout(r, 300));
    const shot = await win.webContents.capturePage({ x: 0, y: 0, width: 1920, height: 1080 });
    const png = shot.getSize().width === 1920 ? shot : shot.resize({ width: 1920, height: 1080 });
    writeFileSync(path.join(out, `${name}.png`), png.toPNG());
    console.log(`✔ promo/${name}.png`);
  }

  app.quit();
});
