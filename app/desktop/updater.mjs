// 앱 업데이트 (Mac, 홈페이지에서 받은 Windows 설치본): download.doitlab.dev의 mac/latest-mac.yml, windows/latest.yml로 새 버전을 확인하고, 사용자가 누르면 받아서 다시 시작한다.
// 화면(오른쪽 아래 팝업)과는 grusoop:update* IPC로 주고받는다.
// - Microsoft Store 설치본은 Store가 업데이트하므로 끈다. 개발 중 실행도 끈다.
// - 다시 시작하기 전에 서버가 진행 중인 작업과 보던 화면을 적어 두고, 새 버전이 켜지면 저절로 이어 간다.
// GRUSOOP_UPDATE_URL: 시험용으로 다른 주소(예: 이 PC의 임시 서버)에서 업데이트를 받을 때
import { app, ipcMain } from 'electron';
import electronUpdater from 'electron-updater';

const { autoUpdater } = electronUpdater;
const CHECK_EVERY_MS = 60 * 60 * 1000;
// 다른 앱을 쓰다 돌아왔을 때 마지막 확인이 이보다 오래됐으면 다시 확인한다
const FOCUS_CHECK_MS = 10 * 60 * 1000;
const IDLE_POLL_MS = 5000;

export function setupUpdater({ getWindow, server }) {
  const enabled = app.isPackaged && ['darwin', 'win32'].includes(process.platform) && !process.windowsStore;
  // phase: off | idle | checking | none | available | downloading | ready | error
  let state = { phase: enabled ? 'idle' : 'off', current: app.getVersion(), version: null, notes: '', percent: 0, error: null, waiting: false, work: [] };
  let idleTimer = null;
  let checkedAt = 0;

  const send = (patch) => {
    state = { ...state, ...patch };
    const win = getWindow();
    if (win && !win.isDestroyed()) win.webContents.send('grusoop:update', state);
  };
  const work = () => server()?.activeWork?.() ?? [];

  ipcMain.handle('grusoop:update-state', () => ({ ...state, work: work() }));
  // 업데이트가 꺼진 곳(Store·개발 중)에서는 autoUpdater를 건드리지 않고 상태만 돌려준다
  ipcMain.handle('grusoop:update-check', () => (enabled ? check(true) : state));
  ipcMain.handle('grusoop:update-download', () => (enabled ? download() : state));
  ipcMain.handle('grusoop:update-install', (_e, when) => (!enabled ? state : when === 'idle' ? installWhenIdle() : installNow()));
  ipcMain.handle('grusoop:update-cancel-wait', () => {
    clearInterval(idleTimer);
    idleTimer = null;
    send({ waiting: false });
  });

  if (!enabled) return;

  if (process.env.GRUSOOP_UPDATE_URL) autoUpdater.setFeedURL({ provider: 'generic', url: process.env.GRUSOOP_UPDATE_URL });
  autoUpdater.autoDownload = false;
  // 받아 두고 다시 시작하지 않은 채 앱을 끄면 끌 때 설치한다
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = null;

  autoUpdater.on('checking-for-update', () => state.phase !== 'downloading' && state.phase !== 'ready' && send({ phase: 'checking', error: null }));
  autoUpdater.on('update-not-available', () => send({ phase: 'none' }));
  autoUpdater.on('update-available', (info) => send({ phase: 'available', version: info.version, notes: releaseNotes(info.releaseNotes) }));
  autoUpdater.on('download-progress', (p) => send({ phase: 'downloading', percent: Math.round(p.percent ?? 0) }));
  autoUpdater.on('update-downloaded', (info) => send({ phase: 'ready', version: info.version, percent: 100, work: work() }));
  // 저절로 확인하다 난 오류(인터넷 끊김 등)는 알리지 않는다. 받던 중이거나 직접 확인한 경우만 알린다 (check, download).
  autoUpdater.on('error', (err) => state.phase === 'downloading' && send({ phase: 'error', error: shortError(err) }));

  async function check(manual = false) {
    // 이미 새 버전을 알리는 중이면 저절로 다시 확인하지 않는다 (팝업이 사라졌다 다시 뜨지 않게)
    if (['downloading', 'ready', ...(manual ? [] : ['available'])].includes(state.phase)) return state;
    checkedAt = Date.now();
    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      send({ phase: manual ? 'error' : 'idle', error: shortError(err) });
    }
    return state;
  }

  async function download() {
    // 확인에 실패해 받을 버전을 모르는 상태(error)에서는 받지 않는다
    if (!state.version || (state.phase !== 'available' && state.phase !== 'error')) return state;
    send({ phase: 'downloading', percent: 0, error: null });
    try {
      await autoUpdater.downloadUpdate();
    } catch (err) {
      send({ phase: 'error', error: shortError(err) });
    }
    return state;
  }

  async function installNow() {
    if (state.phase !== 'ready') return state;
    clearInterval(idleTimer);
    const win = getWindow();
    let hash = '';
    try {
      if (win && !win.isDestroyed()) hash = new URL(win.webContents.getURL()).hash.replace(/^#\/?/, '');
    } catch {}
    await Promise.resolve(server()?.prepareRestart?.({ hash, bounds: win && !win.isDestroyed() && !win.isMinimized() ? win.getBounds() : null })).catch(() => {});
    // 창을 닫기 전에 서버 정리(shutdown)는 will-quit에서 한다
    setImmediate(() => autoUpdater.quitAndInstall(false, true));
    return state;
  }

  // 진행 중인 작업이 모두 끝나면 다시 시작한다
  function installWhenIdle() {
    if (!work().length) return installNow();
    send({ waiting: true, work: work() });
    clearInterval(idleTimer);
    idleTimer = setInterval(() => {
      const left = work();
      if (left.length) return send({ work: left });
      installNow().catch((err) => send({ phase: 'error', waiting: false, error: shortError(err) }));
    }, IDLE_POLL_MS);
    return state;
  }

  // 켜자마자 한 번, 그 뒤로 한 시간마다, 그리고 창으로 돌아왔을 때 확인한다
  check();
  app.on('browser-window-focus', () => Date.now() - checkedAt > FOCUS_CHECK_MS && check());
  setInterval(() => check(), CHECK_EVERY_MS);
  // 메뉴의 '업데이트 확인'이 쓴다
  return { enabled, check };
}

function releaseNotes(notes) {
  if (!notes) return '';
  if (Array.isArray(notes)) return notes.map((n) => n.note ?? '').join('\n');
  return String(notes).replace(/<[^>]+>/g, '').trim();
}

function shortError(err) {
  const msg = String(err?.message ?? err);
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|net::ERR/i.test(msg)) return '인터넷에 연결되지 않아 업데이트를 확인하지 못했습니다.';
  if (/signature|not signed by/i.test(msg)) return '받은 파일의 서명을 확인하지 못했습니다. 홈페이지에서 새 버전을 받아 설치하세요.';
  return msg.split('\n')[0].slice(0, 200);
}
