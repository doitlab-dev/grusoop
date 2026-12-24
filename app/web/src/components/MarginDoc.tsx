// 가운데에 문서를, 오른쪽 칸(notesEl)에 의견을 문서 순서대로 놓는다. '본문에서 보기'를 누르면 그 문장으로, 색칠한 문장이나 '의견 n개'를 누르면 그 의견으로 간다.
// 의견이 가리키는 문장(quote)이 문서에 있으면 색칠한다. 문서 글은 건드리지 않고 CSS Custom Highlight로 칠한다.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ReviewItem } from '../api';
import { createPortal } from 'react-dom';
import { SafeMarkdown as Markdown } from './SafeMarkdown';

interface Section {
  heading: string;
  body: string;
}

const numberOf = (s: string) => s.match(/\d+(?:\.\d+)*/)?.[0] ?? '';
// 비교용: 띄어쓰기와 마크다운 기호를 뺀다
const NOISE = /[\s*_`#|>~]/;
const squash = (s: string) => [...s].filter((c) => !NOISE.test(c)).join('').toLowerCase();

// 마크다운으로 그리면 화면에서 사라지는 것: 목록 기호, 링크 주소, 역슬래시
const rendered = (s: string) =>
  s
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(?:[-+*]|\d+[.)])\s+/gm, '')
    .replace(/\\([^\w\s])/g, '$1');

// 제목으로 볼 줄: 마크다운 제목, 또는 Word·PDF에서 꺼낸 글의 '3.2 결제' 같은 번호 붙은 짧은 줄
function headingOf(line: string, markdown: boolean) {
  const md = line.match(/^#{1,4}\s+(.+?)\s*#*$/);
  if (md) return md[1];
  if (markdown) return null;
  const t = line.trim();
  return /^(?:제\s*\d+\s*[장절조]|\d+(?:\.\d+)*\.?)\s+\S/.test(t) && t.length <= 50 && !/[.!?,;:|]$|[다요]$/.test(t) ? t : null;
}

function splitDoc(text: string, markdown: boolean): Section[] {
  const out: Section[] = [{ heading: '', body: '' }];
  let fence = false;
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const h = fence ? null : headingOf(line, markdown);
    if (h) out.push({ heading: h, body: '' });
    else out[out.length - 1].body += `${line}\n`;
  }
  return out.filter((s, i) => i > 0 || s.body.trim());
}

// 의견이 달릴 섹션 번호. 문장이 있는 곳이 먼저, 그다음 섹션 번호, 제목 순서로 찾고 못 찾으면 -1(문서 전체)
function placeOf(it: ReviewItem, sections: Section[], squashed: string[]) {
  const place = String(it.location ?? ''); // 예전 기록에는 숫자로 저장된 것도 있다
  const num = numberOf(place);
  const loc = squash(place);
  const byPlace = sections.findIndex((s) => (num && /^\D{0,3}\d/.test(s.heading) ? numberOf(s.heading) === num : false));
  const quote = it.quote ? squash(it.quote) : '';
  if (quote.length > 3) {
    if (byPlace >= 0 && squashed[byPlace].includes(quote)) return byPlace;
    const at = squashed.findIndex((s) => s.includes(quote));
    if (at >= 0) return at;
  }
  if (byPlace >= 0) return byPlace;
  if (loc.length < 2) return -1;
  return sections.findIndex((s) => {
    const h = squash(s.heading);
    return h.length > 1 && (h.includes(loc) || loc.includes(h));
  });
}

// 화면에 그려진 글에서 문장을 찾아 범위로 돌려준다
function rangeOf(root: Element, quote: string): Range | null {
  // 적힌 그대로 먼저 찾고, 없으면 마크다운 기호를 뺀 글로 찾는다
  const wants = [squash(quote), squash(rendered(quote))].filter((w) => w.length > 3);
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const at: { node: Text; offset: number }[] = [];
  let all = '';
  for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
    if (n.parentElement?.closest('.section-notes')) continue; // '의견 n개' 버튼은 문서 글이 아니다
    for (let i = 0; i < n.data.length; i++) {
      const c = n.data[i];
      if (NOISE.test(c)) continue;
      const low = c.toLowerCase();
      for (let k = 0; k < low.length; k++) at.push({ node: n, offset: i });
      all += low;
    }
  }
  const want = wants.find((w) => all.includes(w));
  if (!want) return null;
  const i = all.indexOf(want);
  const range = document.createRange();
  range.setStart(at[i].node, at[i].offset);
  const end = at[i + want.length - 1];
  range.setEnd(end.node, end.offset + 1);
  return range;
}

const PAINT = { 중요: 'review-important', 보통: 'review-normal', 제안: 'review-suggest' } as const;
const ACTIVE = 'review-active';
const smooth = () => (window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth');

export function MarginDoc({ name, text, items, renderItem, notesEl, onShowNotes }: { name: string; text: string; items: ReviewItem[]; renderItem: (it: ReviewItem) => ReactNode; notesEl: HTMLElement | null; onShowNotes: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const ranges = useRef(new Map<string, Range>());
  // 마우스·초점이 머무는 의견과, 눌러서 고른 의견. 고른 것은 다른 곳을 누를 때까지 남는다
  const [hovered, setHovered] = useState<string | null>(null);
  const [pinned, setPinned] = useState<string | null>(null);
  const wanted = hovered ?? pinned;
  const active = items.some((it) => it.id === wanted) ? wanted : null; // 거르기로 빠진 의견은 강조하지 않는다
  // Word·엑셀 등에서 꺼낸 글은 '## 시트 1' 같은 제목이 있어도 줄바꿈이 살아 있어야 한다
  const markdown = /\.(md|markdown)$/i.test(name) || (!/\.(docx|pptx|xlsx|hwpx|pdf|txt|csv)$/i.test(name) && /^#{1,3} \S/m.test(text));
  const sections = useMemo(() => splitDoc(text, markdown), [text, markdown]);
  const placed = useMemo(() => {
    const squashed = sections.map((s) => squash(`${s.heading}${s.body}`));
    const map = new Map<number, ReviewItem[]>();
    for (const it of items) {
      const at = placeOf(it, sections, squashed);
      map.set(at, [...(map.get(at) ?? []), it]);
    }
    return map;
  }, [items, sections]);

  // 문장 색칠. 판정마다 다른 색을 쓴다
  useEffect(() => {
    const root = box.current;
    if (!root || !('highlights' in CSS)) return;
    const found = new Map<string, Range>();
    for (const [at, list] of placed) {
      const section = root.querySelector(`[data-section="${at}"]`);
      if (!section) continue;
      for (const it of list) {
        const r = it.quote && rangeOf(section, it.quote);
        if (r) found.set(it.id, r);
      }
    }
    ranges.current = found;
    for (const [severity, key] of Object.entries(PAINT)) {
      CSS.highlights.set(key, new Highlight(...items.filter((it) => it.severity === severity && found.has(it.id)).map((it) => found.get(it.id)!)));
    }
    return () => Object.values(PAINT).forEach((key) => CSS.highlights.delete(key));
  }, [items, placed]);

  // 의견에 마우스를 올리거나 초점이 가면 그 문장을 진하게
  useEffect(() => {
    const r = active && ranges.current.get(active);
    if (!r || !('highlights' in CSS)) return;
    const h = new Highlight(r);
    h.priority = 1;
    CSS.highlights.set(ACTIVE, h);
    return () => void CSS.highlights.delete(ACTIVE);
  }, [active, placed]);

  // 의견이 가리키는 문장을 가운데로 보이게 한다. 문장을 못 찾았으면 그 섹션으로 간다.
  // 섹션 하나가 여러 화면만큼 길 수 있어서, 요소가 아니라 문장이 그려진 자리로 간다.
  function toText(id: string, at: number) {
    const section = box.current?.querySelector<HTMLElement>(`[data-section="${at}"]`);
    const scroller = box.current?.closest('.review-scroll');
    const rect = ranges.current.get(id)?.getBoundingClientRect();
    if (rect?.height && scroller) {
      const view = scroller.getBoundingClientRect();
      scroller.scrollBy({ top: rect.top - view.top - (view.height - rect.height) / 2, behavior: smooth() });
    } else section?.scrollIntoView({ block: 'start', behavior: smooth() });
    section?.focus({ preventScroll: true });
    setPinned(id);
  }

  // 의견 칸이 접혀 있으면 펼치고 그 의견을 보여 준다
  function toNote(id: string, focus = false) {
    onShowNotes();
    setPinned(id);
    requestAnimationFrame(() => {
      const note = notesEl?.querySelector<HTMLElement>(`[data-note="${CSS.escape(id)}"]`);
      note?.scrollIntoView({ block: 'center', behavior: smooth() });
      if (focus) note?.focus({ preventScroll: true });
    });
  }

  // 누른 자리의 색칠한 문장을 찾는다. 글을 끌어 고르는 중이면 그대로 둔다
  function onDocClick(e: MouseEvent) {
    if (!window.getSelection()?.isCollapsed) return;
    for (const [id, r] of ranges.current) {
      if ([...r.getClientRects()].some((b) => e.clientX >= b.left && e.clientX <= b.right && e.clientY >= b.top && e.clientY <= b.bottom)) return toNote(id);
    }
    setPinned(null);
  }

  const notes = (list: ReviewItem[] = [], at = -1) =>
    list.map((it) => (
      <div key={it.id} className={active === it.id ? 'margin-note on' : 'margin-note'} data-note={it.id} tabIndex={-1} onMouseEnter={() => setHovered(it.id)} onMouseLeave={(e) => !e.currentTarget.contains(document.activeElement) && setHovered(null)} onFocus={() => setHovered(it.id)} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setHovered(null)}>
        {renderItem(it)}
        {at >= 0 && (
          <button type="button" className="note-jump" onClick={() => toText(it.id, at)}>
            본문에서 보기
          </button>
        )}
      </div>
    ));
  const order = [-1, ...sections.map((_, i) => i)].filter((at) => placed.has(at));

  return (
    <>
      <div className="margin-doc" ref={box} onClick={(e) => onDocClick(e.nativeEvent)}>
        {sections.map((s, i) => (
          <section key={i} className="margin-text" data-section={i} tabIndex={-1}>
            {s.heading && <h3>{s.heading.replace(/\*\*/g, '')}</h3>}
            {placed.has(i) && (
              <button type="button" className="section-notes" onClick={(e) => (e.stopPropagation(), toNote(placed.get(i)![0].id, true))}>
                의견 {placed.get(i)!.length}개
              </button>
            )}
            {s.body.trim() && (markdown ? <Markdown>{s.body}</Markdown> : <div className="margin-plain">{s.body.trim().replace(/\n{3,}/g, '\n\n')}</div>)}
          </section>
        ))}
      </div>
      {notesEl &&
        createPortal(
          order.map((at) => (
            <section key={at} className="margin-notes">
              <h3>{at < 0 ? '문서 전체' : sections[at].heading.replace(/\*\*/g, '') || '첫머리'}</h3>
              {notes(placed.get(at), at)}
            </section>
          )),
          notesEl,
        )}
    </>
  );
}
