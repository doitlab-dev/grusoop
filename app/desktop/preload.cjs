// 화면(app/web)이 앱 창 안에서 열렸는지 알 수 있게 하고, 창을 앞으로 가져오기, Dock 배지 숫자, 폴더 고르기, 파일 경로, 앱 업데이트만 열어 준다
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('grusoop', {
  focus: () => ipcRenderer.send('grusoop:focus'),
  setBadge: (count) => ipcRenderer.send('grusoop:badge', Number(count) || 0),
  pickFolder: () => ipcRenderer.invoke('grusoop:pick-folder'),
  savePdf: (html, fileName) => ipcRenderer.invoke('grusoop:save-pdf', String(html), String(fileName)),
  // 사용자가 고른 파일의 경로 (리뷰한 원본 옆에 복사본을 만들 때). 경로를 모르면 빈 문자열
  pathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },
  update: {
    state: () => ipcRenderer.invoke('grusoop:update-state'),
    check: () => ipcRenderer.invoke('grusoop:update-check'),
    download: () => ipcRenderer.invoke('grusoop:update-download'),
    // when: 'now' 지금 다시 시작 | 'idle' 진행 중인 작업이 끝나면 다시 시작
    install: (when) => ipcRenderer.invoke('grusoop:update-install', when === 'idle' ? 'idle' : 'now'),
    cancelWait: () => ipcRenderer.invoke('grusoop:update-cancel-wait'),
    onChange: (fn) => {
      const listener = (_e, state) => fn(state);
      ipcRenderer.on('grusoop:update', listener);
      return () => ipcRenderer.removeListener('grusoop:update', listener);
    },
  },
});
