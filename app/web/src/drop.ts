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

// 홈에서 적은 글과 붙인 파일을 다음에 열 새 토론·리뷰 화면으로 넘긴다
let pendingText = '';
export function holdStart(text: string, files: File[]) {
  pendingText = text;
  pending = files;
}

export function takeStartText() {
  const t = pendingText;
  pendingText = '';
  return t;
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

// 클립보드의 이미지를 붙여넣기(⌘V·Ctrl+V)로 받는다. 글을 붙여넣을 때는 건드리지 않는다. onImages가 null이면 듣지 않는다.
export function usePastedImages(onImages: ((files: File[]) => void) | null) {
  const latest = useRef(onImages);
  latest.current = onImages;
  const on = Boolean(onImages);
  useEffect(() => {
    if (!on) return;
    const paste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (!files.length || !latest.current) return;
      e.preventDefault();
      // 클립보드 이미지는 이름이 image.png로 같아서 시각을 붙여 구분한다
      const stamp = Date.now();
      latest.current(files.map((f, i) => new File([f], f.name && f.name !== 'image.png' ? f.name : `붙여넣은-이미지-${stamp}-${i + 1}.${f.type.split('/')[1] || 'png'}`, { type: f.type })));
    };
    document.addEventListener('paste', paste);
    return () => document.removeEventListener('paste', paste);
  }, [on]);
}
