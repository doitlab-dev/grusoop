// Grusoop 데스크톱 앱: 앱 안에서 로컬 서버를 띄우고, 그 화면을 앱 창에 연다.
// 화면과 서버 코드는 브라우저로 쓰던 것(app/web, app/server)을 그대로 쓴다.
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setupUpdater } from './updater.mjs';
import { setupMenu } from './menu.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
// 설치본은 Resources/grusoop 아래에, 개발 중에는 저장소에 있는 파일을 쓴다 (둘 다 같은 폴더 구조)
const root = app.isPackaged ? path.join(process.resourcesPath, 'grusoop') : path.join(here, '..', '..');
// 브라우저 버전과 같은 주소를 쓰도록 가능하면 항상 같은 포트로 띄운다
const PREFERRED_PORT = 8787;
const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';

let win = null;
let baseUrl = '';
let server = null;

// Finder나 시작 메뉴로 연 앱은 터미널의 PATH를 모른다. 그대로 두면 claude, codex 같은 AI를 찾지 못하므로
// 로그인 셸에서 PATH를 받아 오고, AI 설치 프로그램들이 흔히 쓰는 폴더를 더한다.
function loginShellPath() {
  // Windows: 레지스트리에 저장된 시스템·사용자 PATH를 다시 읽는다 (앱을 켠 뒤에 설치한 AI도 찾도록)
  if (isWin) {
    return new Promise((resolve) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-Command', "[Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')"],
        { timeout: 8000, windowsHide: true },
        (_err, stdout) => resolve(String(stdout ?? '').trim()),
      );
    });
  }
  const mark = '__GRUSOOP_PATH__';
  return new Promise((resolve) => {
    execFile(
      process.env.SHELL || '/bin/zsh',
      ['-ilc', `printf "${mark}%s${mark}" "$PATH"`],
      { timeout: 8000 },
      (_err, stdout) => resolve(String(stdout ?? '').match(new RegExp(`${mark}(.*)${mark}`))?.[1] ?? ''),
    );
  });
}

async function fixPath() {
  const home = os.homedir();
  const sep = isWin ? ';' : ':';
  const common = isWin
    ? [
        // 환경 변수가 비어 있으면 상대 경로('npm')가 PATH에 들어가지 않게 뺀다
        process.env.APPDATA && path.join(process.env.APPDATA, 'npm'),
        path.join(home, '.local', 'bin'),
        process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs'),
        path.join(home, 'scoop', 'shims'),
        path.join(home, '.bun', 'bin'),
        path.join(home, '.opencode', 'bin'),
      ]
    : ['/opt/homebrew/bin', '/usr/local/bin', path.join(home, '.local', 'bin'), path.join(home, '.npm-global', 'bin'), path.join(home, '.opencode', 'bin'), path.join(home, '.bun', 'bin')];
  const parts = [...(await loginShellPath()).split(sep), ...(process.env.PATH ?? '').split(sep), ...common];
  process.env.PATH = [...new Set(parts.filter(Boolean))].join(sep);
}

async function startServer() {
  // Microsoft Store(MSIX)로 설치된 앱이면 서버에 알린다 (AI 직접 설치를 끈다)
  if (process.windowsStore) process.env.GRUSOOP_STORE = '1';
  server = await import(pathToFileURL(path.join(root, 'app', 'server', 'src', 'index.mjs')).href);
  try {
    return await server.startServer(PREFERRED_PORT);
  } catch (err) {
    if (err.code !== 'EADDRINUSE') throw err;
    // 8787을 다른 프로그램(예: 터미널로 띄운 Grusoop)이 쓰고 있으면 빈 포트로 띄운다
    return server.startServer(0);
  }
}

function showWindow() {
  if (!win) return createWindow();
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
  if (isMac) app.focus({ steal: true });
}

// restore: 업데이트로 다시 켰을 때 보던 화면(#/…)과 창 위치
function createWindow(restore = null) {
  win = new BrowserWindow({
    width: 1360,
    height: 900,
    ...(restore?.bounds ?? {}),
    minWidth: 960,
    minHeight: 640,
    title: 'Grusoop',
    backgroundColor: '#f5f5f5',
    autoHideMenuBar: true,
    show: false,
    webPreferences: { preload: path.join(here, 'preload.cjs') },
  });
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => {
    win = null;
  });
  // 설치 안내 같은 바깥 링크는 앱 창이 아니라 기본 브라우저로 연다
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (url.startsWith(baseUrl)) return;
    event.preventDefault();
    if (/^https?:/.test(url)) shell.openExternal(url);
  });
  // 로컬 API 토큰은 주소의 ?t=로 화면에 넘긴다 (화면이 읽고 주소창에서 지운다)
  const entry = server?.apiToken ? `${baseUrl}?t=${encodeURIComponent(server.apiToken)}` : baseUrl;
  win.loadURL(restore?.hash ? `${entry}#/${restore.hash}` : entry);
}

// 토론 주제 같은 글이 파일 이름이 되므로 경로 구분자·Windows 금지 문자를 바꾼다
function pdfName(name) {
  const base = String(name ?? '')
    .replace(/\.pdf$/i, '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/[. ]+$/, '')
    .trim()
    .slice(0, 120);
  return `${base || 'Grusoop'}.pdf`;
}

// 서버 쪽에서 놓친 오류 하나로 앱 전체가 오류 창을 띄우지 않게, 기록만 남긴다
process.on('uncaughtException', (err) => console.error('[grusoop] 처리되지 않은 오류:', err));
process.on('unhandledRejection', (err) => console.error('[grusoop] 처리되지 않은 Promise 오류:', err));

if (!app.requestSingleInstanceLock()) {
  // 이미 켜져 있으면 새로 띄우지 않고 켜진 창을 앞으로 가져온다
  app.quit();
} else {
  app.on('second-instance', showWindow);
  ipcMain.on('grusoop:focus', showWindow);
  // 창이 뒤에 있는 동안 온 알림 수를 Dock(Mac) 아이콘에 띄운다
  ipcMain.on('grusoop:badge', (_e, count) => app.setBadgeCount(count));
  // 결과를 PDF로 저장: 화면이 만든 HTML을 숨은 창에 띄워 PDF로 찍고, 저장 위치를 묻는다
  // 긴 기록은 data: 주소 길이 제한을 넘으므로 HTML을 임시 파일로 써서 연다
  ipcMain.handle('grusoop:save-pdf', async (_e, html, fileName) => {
    const r = await dialog.showSaveDialog(win, { title: 'PDF로 저장', defaultPath: path.join(app.getPath('documents'), pdfName(fileName)), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
    if (r.canceled || !r.filePath) return null;
    const page = new BrowserWindow({ show: false, webPreferences: { javascript: false, offscreen: true } });
    const dir = await mkdtemp(path.join(os.tmpdir(), 'grusoop-pdf-'));
    try {
      const file = path.join(dir, 'page.html');
      await writeFile(file, String(html ?? ''), 'utf8');
      await page.loadFile(file);
      const pdf = await page.webContents.printToPDF({ pageSize: 'A4', printBackground: true, preferCSSPageSize: true });
      await writeFile(r.filePath, pdf);
      return r.filePath;
    } finally {
      page.destroy();
      await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  });
  // CLI 채팅의 작업 폴더 고르기 (고르지 않으면 null)
  ipcMain.handle('grusoop:pick-folder', async () => {
    const r = await dialog.showOpenDialog(win, { title: '작업 폴더 고르기', properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });

  app.whenReady().then(async () => {
    try {
      await fixPath();
      const port = await startServer();
      baseUrl = `http://127.0.0.1:${port}/`;
      createWindow(server.restartInfo?.());
      const updater = setupUpdater({ getWindow: () => win, server: () => server });
      setupMenu({ getWindow: () => win, showWindow, checkUpdate: updater?.enabled ? () => updater.check(true) : null });
    } catch (err) {
      dialog.showErrorBox('Grusoop을 시작하지 못했습니다', String(err?.stack ?? err));
      app.quit();
    }
  });

  // Mac은 창을 닫아도 앱이 남아 진행 중인 토론을 이어 간다. Dock 아이콘을 누르면 창이 다시 열린다.
  app.on('activate', () => {
    if (baseUrl) showWindow();
  });
  app.on('window-all-closed', () => {
    if (!isMac) app.quit();
  });
  // 끌 때 돌던 AI CLI와 터미널을 남기지 않는다 (업데이트로 다시 켤 때도 마찬가지)
  app.on('will-quit', () => server?.shutdown?.());
}
