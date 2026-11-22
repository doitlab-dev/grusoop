// 이 PC(이 브라우저)에만 남는 화면 설정: 알림을 어떻게 받을지
import { useCallback, useState } from 'react';

const KEYS = {
  desktopNotices: 'grusoop.notify.desktop',
  inAppNotices: 'grusoop.notify.inapp',
} as const;

export type PrefKey = keyof typeof KEYS;

// 저장소를 못 쓰면 기본값(켜짐)으로 동작한다
export function readPref(key: PrefKey): boolean {
  try {
    return localStorage.getItem(KEYS[key]) !== '0';
  } catch {
    return true;
  }
}

export function usePref(key: PrefKey) {
  const [value, setValue] = useState(() => readPref(key));
  const set = useCallback(
    (next: boolean) => {
      setValue(next);
      try {
        localStorage.setItem(KEYS[key], next ? '1' : '0');
      } catch {
        // 저장이 막혀 있으면 이번 화면에서만 유지한다
      }
    },
    [key],
  );
  return [value, set] as const;
}
