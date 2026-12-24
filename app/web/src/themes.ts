// 화면 테마: 색 묶음 하나가 테마 하나다. 고른 테마의 색을 <html>의 --g-* 변수에 넣으면 앱 전체가 바뀐다 (styles.css 맨 위 참고).
// 고른 값은 이 PC의 이 앱에만 남는다.
import { useSyncExternalStore } from 'react';
import type { ITheme } from '@xterm/xterm';

type Mode = 'light' | 'dark';
export type ThemeGroup = '기본' | '밝은 테마' | '어두운 테마';

export interface AppTheme {
  id: string;
  name: string;
  group: ThemeGroup;
  mode: Mode;
  // 옆 칸 바탕, 가운데 바탕, 버튼·고른 줄 바탕, 선, 글자, 흐린 글자, 강조, 강조 위 글자
  c: [string, string, string, string, string, string, string, string];
}

export const THEMES: AppTheme[] = [
  { id: 'white', name: '화이트', group: '기본', mode: 'light', c: ['#fafafa', '#ffffff', '#efeff1', '#e1e1e5', '#18181b', '#5c5f66', '#c4d851', '#05291d'] },
  { id: 'charcoal', name: '차콜', group: '기본', mode: 'dark', c: ['#1c1d1f', '#232427', '#313338', '#3a3c42', '#f2f2f3', '#abadb5', '#c4d851', '#05291d'] },
  { id: 'github-light', name: 'GitHub Light', group: '밝은 테마', mode: 'light', c: ['#f6f8fa', '#ffffff', '#eaeef2', '#d0d7de', '#1f2328', '#59636e', '#0969da', '#ffffff'] },
  { id: 'vscode-light', name: 'VS Code Light+', group: '밝은 테마', mode: 'light', c: ['#f3f3f3', '#ffffff', '#e4e6f1', '#dddddd', '#1f1f1f', '#5f5f5f', '#006ab1', '#ffffff'] },
  { id: 'catppuccin-latte', name: 'Catppuccin Latte', group: '밝은 테마', mode: 'light', c: ['#e6e9ef', '#eff1f5', '#d6dae3', '#c5c9d4', '#3f4259', '#575a72', '#8839ef', '#ffffff'] },
  { id: 'gruvbox-light', name: 'Gruvbox Light', group: '밝은 테마', mode: 'light', c: ['#f2e5bc', '#fbf1c7', '#e3d3a6', '#d5c4a1', '#3c3836', '#5f564e', '#9d0006', '#fbf1c7'] },
  { id: 'solarized-light', name: 'Solarized Light', group: '밝은 테마', mode: 'light', c: ['#eee8d5', '#fdf6e3', '#e3dcc6', '#d9d2be', '#073642', '#48606a', '#1b679c', '#ffffff'] },
  { id: 'rose-pine-dawn', name: 'Rosé Pine Dawn', group: '밝은 테마', mode: 'light', c: ['#f2e9e1', '#faf4ed', '#e8dfda', '#dcd3ce', '#464261', '#5f5b78', '#286983', '#ffffff'] },
  { id: 'forest', name: '그루숲 포레스트', group: '어두운 테마', mode: 'dark', c: ['#05291d', '#0a3326', '#164434', '#20503e', '#fef3e3', '#afc4b7', '#c4d851', '#05291d'] },
  { id: 'github-dark', name: 'GitHub Dark', group: '어두운 테마', mode: 'dark', c: ['#010409', '#0d1117', '#212830', '#30363d', '#e6edf3', '#9198a1', '#4493f8', '#0d1117'] },
  { id: 'catppuccin-mocha', name: 'Catppuccin Mocha', group: '어두운 테마', mode: 'dark', c: ['#181825', '#1e1e2e', '#313244', '#3b3d52', '#cdd6f4', '#a6adc8', '#cba6f7', '#1e1e2e'] },
  { id: 'tokyo-night', name: 'Tokyo Night', group: '어두운 테마', mode: 'dark', c: ['#16161e', '#1a1b26', '#292e42', '#2f3549', '#c0caf5', '#9aa5ce', '#7aa2f7', '#16161e'] },
];

const VARS = ['--g-side', '--g-main', '--g-raised', '--g-line', '--g-text', '--g-sub', '--g-accent', '--g-on-accent'];

// 중요·성공·주의·안내 색은 어두운 테마에서만 밝게 바꾼다 (밝은 값은 styles.css의 기본값)
const DARK_STATUS: Record<string, string> = {
  '--g-red': '#ff9a8f',
  '--g-green': '#86dba4',
  '--g-amber': '#f5bf74',
  '--g-blue': '#9cc3ff',
};

// 'system'은 이 컴퓨터의 밝게·어둡게 설정을 따라 화이트와 차콜을 오간다
export const SYSTEM = 'system';
const KEY = 'grusoop.theme';
const media = window.matchMedia('(prefers-color-scheme: dark)');
const listeners = new Set<() => void>();

function read() {
  try {
    const v = localStorage.getItem(KEY);
    return v === SYSTEM || THEMES.some((t) => t.id === v) ? v! : 'white';
  } catch {
    return 'white';
  }
}

let chosen = read();
let current = resolve();

function resolve() {
  const id = chosen === SYSTEM ? (media.matches ? 'charcoal' : 'white') : chosen;
  return THEMES.find((t) => t.id === id) ?? THEMES[0];
}

function apply() {
  current = resolve();
  const style = document.documentElement.style;
  VARS.forEach((v, i) => style.setProperty(v, current.c[i]));
  for (const [v, color] of Object.entries(DARK_STATUS)) {
    if (current.mode === 'dark') style.setProperty(v, color);
    else style.removeProperty(v);
  }
  listeners.forEach((f) => f());
}

apply();
media.addEventListener('change', () => chosen === SYSTEM && apply());

export function setTheme(id: string) {
  chosen = id;
  try {
    localStorage.setItem(KEY, id);
  } catch {
    // 저장이 막혀 있으면 이번에 켠 동안만 유지한다
  }
  apply();
}

export function onThemeChange(fn: () => void) {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

export const useAppTheme = () => useSyncExternalStore(onThemeChange, () => current);
export const useThemeChoice = () => useSyncExternalStore(onThemeChange, () => chosen);

const LIGHT_ANSI: ITheme = {
  selectionBackground: '#9cc3ff66',
  black: '#18181b', red: '#b91c1c', green: '#15703a', yellow: '#8a5a06', blue: '#1d4ed8', magenta: '#a21caf', cyan: '#0e6a80', white: '#52525b',
  brightBlack: '#63636b', brightRed: '#c81e1e', brightGreen: '#137a3b', brightYellow: '#9a4a07', brightBlue: '#2459d8', brightMagenta: '#b021c1', brightCyan: '#0b7088', brightWhite: '#3f3f46',
};
const DARK_ANSI: ITheme = {
  selectionBackground: '#9cc3ff44',
  black: '#3a3c42', red: '#ff9a8f', green: '#86dba4', yellow: '#f5bf74', blue: '#9cc3ff', magenta: '#e2a8f5', cyan: '#86d9e6', white: '#d4d4d8',
  brightBlack: '#9a9ca5', brightRed: '#ffb3aa', brightGreen: '#a5e8bd', brightYellow: '#fad49c', brightBlue: '#bcd7ff', brightMagenta: '#ecc4fa', brightCyan: '#aae6ef', brightWhite: '#ffffff',
};

// 앱 안 터미널(작업실, 로그인 창)의 색. 밝은 테마에서는 어두운 바탕을 가정한 CLI의 흰·노란 글자를 읽히는 진한 색으로 바꾼다.
export function termTheme(): ITheme {
  const [, main, , , text] = current.c;
  return { ...(current.mode === 'dark' ? DARK_ANSI : LIGHT_ANSI), background: main, foreground: text, cursor: text, cursorAccent: main };
}
