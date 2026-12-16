// 자료함: 서비스 소개·타깃·정책서처럼 자주 쓰는 자료를 저장해 두고, 토론·리뷰·발굴을 시작할 때 붙인다.
// always가 켜진 자료(기본 맥락 카드)는 시작 화면에서 처음부터 골라져 있다. ~/.ai-council/library.json에 이 PC에만 저장한다.
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ROOT, queueFile, writeJsonAtomic } from './store.mjs';

const FILE = path.join(ROOT, 'library.json');
const MAX_ITEMS = 30;
const MAX_TEXT = 60000; // 자료 하나
const MAX_TOTAL = 400000; // 전체

// 파일이 없으면 빈 자료함. 읽기·해석에 실패하면 빈 목록으로 덮어쓰지 않게 오류로 알린다.
async function readAll() {
  let raw;
  try {
    raw = await readFile(FILE, 'utf8');
  } catch (err) {
    if (err?.code === 'ENOENT') return [];
    throw new Error(`자료함 파일을 읽지 못했습니다. (${err?.code ?? err?.message ?? err})`);
  }
  let list;
  try {
    list = JSON.parse(raw);
  } catch {
    throw new Error(`자료함 파일(${FILE})이 손상되어 열지 못했습니다. 파일을 고치거나 옮긴 뒤 다시 여세요.`);
  }
  return Array.isArray(list) ? list.filter((x) => x && typeof x.id === 'string' && typeof x.name === 'string' && typeof x.text === 'string') : [];
}

export function listLibrary() {
  return readAll();
}

function cleanItem(x) {
  if (!x || typeof x !== 'object') throw new Error('자료가 올바르지 않습니다.');
  if (typeof x.name !== 'string' || typeof x.text !== 'string') throw new Error('자료 이름과 내용은 글자여야 합니다.');
  const name = x.name.trim().slice(0, 80);
  const text = x.text.trim();
  if (!name) throw new Error('자료 이름을 입력하세요.');
  if (!text) throw new Error(`'${name}' 내용이 비어 있습니다.`);
  if (text.length > MAX_TEXT) throw new Error(`'${name}'이(가) 너무 깁니다. 자료 하나는 ${MAX_TEXT.toLocaleString()}자까지입니다.`);
  return { name, text, always: x.always === true, updatedAt: new Date().toISOString() };
}

const validId = (id) => typeof id === 'string' && /^[\w-]{1,40}$/.test(id);

// 자료 하나를 추가(id 없음)하거나 바꾼다. 다른 화면에서 바꾼 자료를 덮어쓰지 않게 늘 파일의 최신 목록에 반영한다.
export function saveLibraryItem(input) {
  const item = cleanItem(input);
  return queueFile(FILE, async () => {
    const list = await readAll();
    let id = input.id;
    if (id) {
      if (!validId(id)) throw new Error('자료 id가 올바르지 않습니다.');
      const i = list.findIndex((x) => x.id === id);
      if (i < 0) throw new Error('없는 자료입니다. 다른 화면에서 지웠을 수 있습니다.');
      list[i] = { id, ...item };
    } else {
      if (list.length >= MAX_ITEMS) throw new Error(`자료는 ${MAX_ITEMS}개까지 저장할 수 있습니다.`);
      id = randomUUID();
      list.push({ id, ...item });
    }
    if (list.reduce((n, x) => n + x.text.length, 0) > MAX_TOTAL) throw new Error(`자료함 전체는 ${MAX_TOTAL.toLocaleString()}자까지입니다. 안 쓰는 자료를 지우세요.`);
    await writeJsonAtomic(FILE, list);
    return { id, list };
  });
}

export function deleteLibraryItem(id) {
  if (!validId(id)) return Promise.reject(new Error('자료 id가 올바르지 않습니다.'));
  return queueFile(FILE, async () => {
    const list = (await readAll()).filter((x) => x.id !== id);
    await writeJsonAtomic(FILE, list);
    return list;
  });
}
