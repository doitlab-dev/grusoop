// 새 아이콘·로고(design/brand/grusoop-app-icon.svg, grusoop-symbol.svg)로 앱 아이콘과 Store 이미지를 다시 만든다.
//   cd app/desktop && npx electron store/make-icons.mjs
// - build/icon.png (Mac·Windows 앱 아이콘 1024), build/appx/*.png (Windows 타일, 투명 배경)
// - store/logos/*.png (Partner Center Store 로고: 타일 3종, 박스·포스터 아트)
import { app, BrowserWindow } from 'electron';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const brand = path.join(here, '..', '..', '..', 'design', 'brand');
const data = (f) => `data:image/svg+xml;base64,${readFileSync(path.join(brand, f)).toString('base64')}`;
const ICON = data('grusoop-app-icon.svg');
const SYMBOL = data('grusoop-symbol.svg');
const WORD = data('grusoop-wordmark.svg');

const page = (w, h, body, bg = 'transparent') => `<!doctype html><html><head><meta charset="utf-8"><style>
* { margin: 0; } html, body { width: ${w}px; height: ${h}px; overflow: hidden; background: ${bg}; }
body { display: flex; align-items: center; justify-content: center; font-family: 'Apple SD Gothic Neo', sans-serif; }
</style></head><body>${body}</body></html>`;
const img = (src, size) => `<img src="${src}" style="width:${size}px;height:${size}px;display:block">`;
const ART_BG = (w, h) =>
  `radial-gradient(${w}px ${h * 0.7}px at 20% 0%, #f3fbe6 0%, transparent 65%), radial-gradient(${w}px ${h * 0.8}px at 100% 100%, #d5eedd 0%, transparent 60%), #eaf5ec`;
const lockup = (w, tagline) => {
  const s = Math.round(w * 0.2);
  return `<div style="display:flex;flex-direction:column;align-items:center">
  <div style="display:flex;align-items:center;gap:${Math.round(s * 0.28)}px">${img(SYMBOL, s)}<img src="${WORD}" style="height:${Math.round(s * 0.62)}px;display:block"></div>
  ${tagline ? `<p style="margin-top:${Math.round(w * 0.06)}px;font-size:${Math.round(w * 0.05)}px;font-weight:700;letter-spacing:-1px;text-align:center;line-height:1.4;color:#3d6b50">${tagline}</p>` : ''}</div>`;
};

const build = path.join(here, '..', 'build');
const JOBS = [
  [path.join(build, 'icon.png'), 1024, 1024, page(1024, 1024, img(ICON, 1024))],
  // Windows 타일: 작은 것은 여백 없는 심볼이 더 또렷하다
  [path.join(build, 'appx', 'Square44x44Logo.png'), 44, 44, page(44, 44, img(SYMBOL, 44))],
  [path.join(build, 'appx', 'StoreLogo.png'), 50, 50, page(50, 50, img(SYMBOL, 50))],
  [path.join(build, 'appx', 'SmallTile.png'), 71, 71, page(71, 71, img(SYMBOL, 56))],
  [path.join(build, 'appx', 'Square150x150Logo.png'), 150, 150, page(150, 150, img(SYMBOL, 110))],
  [path.join(build, 'appx', 'LargeTile.png'), 310, 310, page(310, 310, img(SYMBOL, 220))],
  [path.join(build, 'appx', 'Wide310x150Logo.png'), 310, 150, page(310, 150, img(SYMBOL, 110))],
  [path.join(here, 'logos', 'tile-300x300.png'), 300, 300, page(300, 300, img(ICON, 300), '#eaf5ec')],
  [path.join(here, 'logos', 'tile-150x150.png'), 150, 150, page(150, 150, img(ICON, 150), '#eaf5ec')],
  [path.join(here, 'logos', 'tile-71x71.png'), 71, 71, page(71, 71, img(ICON, 71), '#eaf5ec')],
  [path.join(here, 'logos', 'box-2160x2160.png'), 2160, 2160, page(2160, 2160, lockup(2160, ''), ART_BG(2160, 2160))],
  [path.join(here, 'logos', 'poster-1440x2160.png'), 1440, 2160, page(1440, 2160, lockup(1440, '여러 AI와 아이디어를 발굴하고<br>토론하고 문서를 검토합니다'), ART_BG(1440, 2160))],
];

// 창을 하나씩 닫아도 앱이 끝나지 않게 한다
app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  for (const [out, w, h, html] of JOBS) {
    const win = new BrowserWindow({ width: w, height: h, show: false, transparent: true, frame: false, backgroundColor: '#00000000', webPreferences: { offscreen: true } });
    win.setContentSize(w, h);
    await win.loadURL(`data:text/html;charset=utf-8;base64,${Buffer.from(html).toString('base64')}`);
    await new Promise((r) => setTimeout(r, 400));
    let shot = await win.webContents.capturePage({ x: 0, y: 0, width: w, height: h });
    if (shot.getSize().width !== w) shot = shot.resize({ width: w, height: h, quality: 'best' });
    writeFileSync(out, shot.toPNG());
    console.log(`✔ ${path.relative(path.join(here, '..'), out)} ${shot.getSize().width}x${shot.getSize().height}`);
    win.destroy();
  }
  app.quit();
});
