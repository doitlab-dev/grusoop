// 기록 정리(프로젝트 묶음·상단 고정)를 여러 화면이 함께 본다. 바꾸면 refreshOrganize()로 모두 다시 그린다.
import { useEffect, useState } from 'react';
import { api, type Organize } from './api';

const EVENT = 'grusoop:organize';
let current: Organize = { projects: [], members: {}, pinned: [] };

export async function refreshOrganize() {
  try {
    current = await api.organize();
    window.dispatchEvent(new Event(EVENT));
  } catch {
    // 서버가 잠깐 답하지 못하면 보던 값을 그대로 둔다
  }
}

export function useOrganize() {
  const [value, setValue] = useState(current);
  useEffect(() => {
    const on = () => setValue(current);
    window.addEventListener(EVENT, on);
    refreshOrganize();
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return value;
}

export const KIND_FILTERS = [
  { id: '', label: '전체' },
  { id: 'ideation', label: '발굴' },
  { id: 'debate', label: '토론' },
  { id: 'review', label: '리뷰' },
  { id: 'chat', label: '작업실' },
] as const;
