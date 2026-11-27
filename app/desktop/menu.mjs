// 앱 메뉴 막대 (한국어). Mac은 화면 맨 위, Windows는 창 위에 숨겨 두고 Alt로 연다.
// 메뉴로 화면을 옮길 때는 화면 주소(#/…)를 바꾸고, 사이드바 접기·빠른 이동은 화면에 신호를 보낸다.
import { app, Menu, shell } from 'electron';

const HOME = 'https://doitlab.dev/products/grusoop/';
const PRIVACY = 'https://grusoop-share.pages.dev/privacy';
const SUPPORT = 'mailto:swahn@doitlab.dev?subject=' + encodeURIComponent('[Grusoop] 문제 알리기');

export function setupMenu({ getWindow, showWindow, checkUpdate }) {
  const isMac = process.platform === 'darwin';
  // 창이 닫혀 있으면(Mac) 먼저 연 뒤에 보낸다
  const run = (js) => {
    let win = getWindow();
    if (!win) {
      showWindow();
      win = getWindow();
    }
    const exec = () => win?.webContents.executeJavaScript(js).catch(() => {});
    if (win?.webContents.isLoading()) win.webContents.once('did-finish-load', exec);
    else exec();
    win?.show();
  };
  const go = (hash) => run(`location.hash = ${JSON.stringify(`#/${hash}`)}`);
  const signal = (name) => run(`window.dispatchEvent(new Event(${JSON.stringify(name)}))`);

  const about = {
    label: 'Grusoop 정보',
    click: () => app.showAboutPanel(),
  };
  app.setAboutPanelOptions({ applicationName: 'Grusoop', applicationVersion: app.getVersion(), copyright: '© Doitlab', website: HOME });

  const template = [
    ...(isMac
      ? [
          {
            label: 'Grusoop',
            submenu: [
              about,
              ...(checkUpdate ? [{ label: '업데이트 확인…', click: () => (go('settings/app'), checkUpdate()) }] : []),
              { type: 'separator' },
              { label: '설정…', accelerator: 'Cmd+,', click: () => go('settings/agents') },
              { type: 'separator' },
              { role: 'hide', label: 'Grusoop 숨기기' },
              { role: 'hideOthers', label: '기타 숨기기' },
              { role: 'unhide', label: '모두 보기' },
              { type: 'separator' },
              { role: 'quit', label: 'Grusoop 종료' },
            ],
          },
        ]
      : []),
    {
      label: '파일',
      submenu: [
        { label: '함께 발굴하기', accelerator: 'CmdOrCtrl+1', click: () => go('ideation') },
        { label: '함께 생각하기', accelerator: 'CmdOrCtrl+2', click: () => go('debate') },
        { label: '함께 검토하기', accelerator: 'CmdOrCtrl+3', click: () => go('review') },
        { label: '작업실', accelerator: 'CmdOrCtrl+4', click: () => go('chat') },
        { type: 'separator' },
        { label: '빠른 이동…', accelerator: 'CmdOrCtrl+K', click: () => signal('grusoop:quick-jump') },
        ...(isMac ? [] : [{ label: '설정…', accelerator: 'Ctrl+,', click: () => go('settings/agents') }]),
        { type: 'separator' },
        isMac ? { role: 'close', label: '창 닫기' } : { role: 'quit', label: '끝내기' },
      ],
    },
    {
      label: '편집',
      submenu: [
        { role: 'undo', label: '실행 취소' },
        { role: 'redo', label: '다시 실행' },
        { type: 'separator' },
        { role: 'cut', label: '잘라내기' },
        { role: 'copy', label: '복사' },
        { role: 'paste', label: '붙여넣기' },
        { role: 'selectAll', label: '모두 선택' },
      ],
    },
    {
      label: '보기',
      submenu: [
        { label: '사이드바 접기/펼치기', accelerator: 'CmdOrCtrl+\\', click: () => signal('grusoop:toggle-sidebar') },
        { type: 'separator' },
        { role: 'zoomIn', label: '확대' },
        { role: 'zoomOut', label: '축소' },
        { role: 'resetZoom', label: '실제 크기' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '전체 화면' },
        // 개발 중에만 개발자 도구를 둔다
        ...(app.isPackaged ? [] : [{ type: 'separator' }, { role: 'reload', label: '새로 고침' }, { role: 'toggleDevTools', label: '개발자 도구' }]),
      ],
    },
    {
      label: '창',
      submenu: [{ role: 'minimize', label: '최소화' }, { role: 'zoom', label: '확대/축소' }, ...(isMac ? [{ type: 'separator' }, { role: 'front', label: '모두 앞으로 가져오기' }] : [])],
    },
    {
      role: 'help',
      label: '도움말',
      submenu: [
        { label: '사용 안내', click: () => shell.openExternal(HOME) },
        { label: '문제 알리기…', click: () => shell.openExternal(SUPPORT) },
        { label: '개인정보처리방침', click: () => shell.openExternal(PRIVACY) },
        ...(isMac ? [] : [{ type: 'separator' }, about]),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
