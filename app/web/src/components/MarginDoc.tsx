// 리뷰 의견을 문서 옆 여백에 단다. 문서를 제목마다 나누고, 의견을 그 섹션 옆에 놓는다.
// 의견이 가리키는 문장(quote)이 문서에 있으면 색칠한다. 문서 글은 건드리지 않고 CSS Custom Highlight로 칠한다.
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import type { ReviewItem } from '../api';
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

export function MarginDoc({ name, text, items, renderItem }: { name: string; text: string; items: ReviewItem[]; renderItem: (it: ReviewItem) => ReactNode }) {
  const id = useId();
  const box = useRef<HTMLDivElement>(null);
  const ranges = useRef(new Map<string, Range>());
  const [active, setActive] = useState<string | null>(null);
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
  }, [active]);

  const notes = (list: ReviewItem[] = []) =>
    list.map((it) => (
      <div key={it.id} className="margin-note" onMouseEnter={() => setActive(it.id)} onMouseLeave={() => setActive(null)} onFocus={() => setActive(it.id)} onBlur={() => setActive(null)}>
        {renderItem(it)}
      </div>
    ));
  const loose = placed.get(-1);

  return (
    <div className="margin-doc" ref={box}>
      {loose && (
        <section className="margin-row" aria-labelledby={`${id}-all`}>
          <div className="margin-text">
            <h3 id={`${id}-all`}>문서 전체</h3>
            <p className="split-note">한 곳을 가리키지 않거나 자리를 찾지 못한 의견입니다.</p>
          </div>
          <div className="margin-notes">{notes(loose)}</div>
        </section>
      )}
      {sections.map((s, i) => (
        <section key={i} className="margin-row">
          <div className="margin-text" data-section={i}>
            {s.heading && <h3>{s.heading.replace(/\*\*/g, '')}</h3>}
            {s.body.trim() && (markdown ? <Markdown>{s.body}</Markdown> : <div className="margin-plain">{s.body.trim().replace(/\n{3,}/g, '\n\n')}</div>)}
          </div>
          <div className="margin-notes">{notes(placed.get(i))}</div>
        </section>
      ))}
    </div>
  );
}
