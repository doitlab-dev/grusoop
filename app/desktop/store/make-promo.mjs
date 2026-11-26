// Store 홍보용 스크린샷 만들기: screenshots/의 앱 화면 위에 제목을 얹어 promo/에 1920×1080 PNG로 저장한다.
//   cd app/desktop && npx electron store/make-promo.mjs
// 문구를 바꾸려면 아래 SHOTS를 고치고 다시 실행한다. 원본 캡처(screenshots/)는 건드리지 않는다.
import { app, BrowserWindow } from 'electron';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SHOTS = [
  ['01-홈', '쓰고 있는 AI들을 한곳에', 'Claude Code, Codex, Gemini CLI처럼 이미 설치한 AI를 찾아 바로 토론과 리뷰를 시작해요'],
  ['02-토론결론', '여러 AI의 토론, 결론은 한눈에', '추천안, 합의점, 의견이 갈린 부분, 다음 할 일까지 사회자 AI가 정리해요'],
  ['03-토론진행', '관점이 다른 AI들이 서로 반박해요', '사용자·개발자·사업 관점을 맡은 AI들이 라운드를 돌며 의견을 주고받아요'],
  ['04-리뷰의견', '리뷰어 AI 여럿이 문서를 동시에 검토', '같은 곳을 짚은 의견은 묶어서 보여 주고, 반영할 의견만 골라요'],
  ['05-리뷰수정본', '고른 의견만 반영한 수정본', '원본과 바뀐 곳을 나란히 비교하고, 코멘트를 달아 그 부분만 다시 고쳐요'],
  ['06-CLI채팅', '채팅하듯 문서를 만들고 고쳐요', 'AI CLI를 앱 안에서 채팅이나 터미널로 열고 작업 폴더에서 바로 작업해요'],
];

const lockup = readFileSync(path.join(here, '..', '..', '..', 'design', 'brand', 'grusoop-lockup.svg'), 'utf8').replace(/<title>.*?<\/title>/, '');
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
.brand > svg { display: block; height: 60px; width: auto; }
.head { position: absolute; top: 92px; left: 0; right: 0; text-align: center; }
h1 { font-size: 76px; font-weight: 800; letter-spacing: -2.5px; line-height: 1.15; }
p { margin-top: 22px; font-size: 32px; font-weight: 500; color: #3d6b50; letter-spacing: -0.6px; }
.shot { position: absolute; left: 50%; top: 310px; width: 1520px; transform: translateX(-50%);
  border-radius: 22px 22px 0 0; overflow: hidden; background: #fff;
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

  // Store 로고: 9:16 포스터 아트, 1:1 박스 아트, 1:1 타일 아이콘 (Partner Center > Store 목록 > Microsoft Store 로고)
  const logos = path.join(here, 'logos');
  mkdirSync(logos, { recursive: true });
  const icon = readFileSync(path.join(here, '..', 'build', 'icon.png')).toString('base64');
  const art = (w, h, tagline) => `<!doctype html><html><head><meta charset="utf-8"><style>
* { margin: 0; } html, body { width: ${w}px; height: ${h}px; overflow: hidden; }
body { font-family: 'Apple SD Gothic Neo', sans-serif; color: #043c1d; display: flex; flex-direction: column; align-items: center; justify-content: center;
  background: radial-gradient(${w}px ${h * 0.7}px at 20% 0%, #f3fbe6 0%, transparent 65%), radial-gradient(${w}px ${h * 0.8}px at 100% 100%, #d5eedd 0%, transparent 60%), #eaf5ec; }
.lockup > svg { display: block; width: ${Math.round(w * 0.78)}px; height: auto; }
p { margin-top: ${Math.round(w * 0.06)}px; font-size: ${Math.round(w * 0.05)}px; font-weight: 700; letter-spacing: -1px; text-align: center; line-height: 1.4; color: #3d6b50; }
</style></head><body><div class="lockup">${lockup}</div>${tagline ? `<p>${tagline}</p>` : ''}</body></html>`;
  const icn = (w) => `<!doctype html><html><head><style>* { margin: 0; } html, body { width: ${w}px; height: ${w}px; overflow: hidden; background: #eaf5ec; }
img { display: block; width: ${w}px; height: ${w}px; }</style></head><body><img src="data:image/png;base64,${icon}"></body></html>`;
  const LOGOS = [
    ['poster-1440x2160', 1440, 2160, art(1440, 2160, '여러 AI가 함께 토론하고<br>문서를 함께 리뷰합니다')],
    ['box-2160x2160', 2160, 2160, art(2160, 2160, '')],
    ['tile-300x300', 300, 300, icn(300)],
    ['tile-150x150', 150, 150, icn(150)],
    ['tile-71x71', 71, 71, icn(71)],
  ];
  for (const [name, w, h, html] of LOGOS) {
    win.setContentSize(w, h);
    await win.loadURL(`data:text/html;charset=utf-8;base64,${Buffer.from(html).toString('base64')}`);
    await new Promise((r) => setTimeout(r, 300));
    let img = await win.webContents.capturePage({ x: 0, y: 0, width: w, height: h });
    if (img.getSize().width !== w) img = img.resize({ width: w, height: h });
    writeFileSync(path.join(logos, `${name}.png`), img.toPNG());
    console.log(`✔ logos/${name}.png`);
  }
  app.quit();
});
