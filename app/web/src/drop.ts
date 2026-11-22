// 앱 창 아무 곳에나 끌어다 놓은 파일을 새 토론·리뷰 화면으로 넘긴다. 빠른 이동(⌘K)을 여는 신호도 여기 둔다.
import { useEffect, useRef } from 'react';

export const QUICK_JUMP_EVENT = 'grusoop:quick-jump';
export const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

let pending: File[] = [];
const takers = new Set<(files: File[]) => void>();

// 받을 화면이 열려 있으면 바로 넘기고, 없으면 false를 돌려준다 (호출한 쪽이 리뷰 화면으로 옮긴다)
export function offerFiles(files: File[]) {
  if (!files.length) return true;
  const taker = [...takers].pop();
  if (taker) {
    taker(files);
    return true;
  }
  pending = files;
  return false;
}

// 새 토론·리뷰 화면이 끌어다 놓은 파일을 받는다
export function useDroppedFiles(onFiles: (files: File[]) => void) {
  const latest = useRef(onFiles);
  latest.current = onFiles;
  useEffect(() => {
    const take = (files: File[]) => latest.current(files);
    if (pending.length) {
      take(pending);
      pending = [];
    }
    takers.add(take);
    return () => {
      takers.delete(take);
    };
  }, []);
}
