// 업로드된 문서에서 텍스트를 꺼내고, 수정본을 DOCX로 만든다
import { createRequire } from 'node:module';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { Document, HeadingLevel, Packer, Paragraph, ShadingType, Table, TableCell, TableLayoutType, TableRow, TextRun, WidthType } from 'docx';

const require = createRequire(import.meta.url);
// pdf-parse의 index.js는 ESM에서 불러오면 테스트 파일을 읽으려 해서, 본체를 직접 불러온다
const pdfParse = require('pdf-parse/lib/pdf-parse.js');

function xmlText(xml, tag) {
  const re = new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`, 'g');
  const out = [];
  for (const m of xml.matchAll(re)) out.push(m[1]);
  return out.join(' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"');
}

function byNumber(a, b) {
  return Number(a.match(/(\d+)\.xml$/)?.[1] ?? 0) - Number(b.match(/(\d+)\.xml$/)?.[1] ?? 0);
}

// 압축 문서(DOCX·PPTX·XLSX·HWPX)를 풀기 전에 풀린 크기와 파일 수를 본다.
// 작은 파일이 풀면서 수 GB로 커지는 문서(압축 폭탄)로 앱이 멈추지 않게 한다.
const MAX_UNZIPPED_BYTES = 200 * 1024 * 1024;
const MAX_ZIP_ENTRIES = 5000;
const PARSE_TIMEOUT_MS = 60_000;
// 엑셀은 같은 글을 여러 칸이 함께 가리켜서, 작은 파일도 글로 풀면 몇백 배로 커질 수 있다. 풀면서 센다.
const MAX_SHEET_CHARS = 10_000_000;

async function checkZip(buffer) {
  let zip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('문서 파일이 손상됐거나 형식이 올바르지 않습니다.');
  }
  const entries = Object.values(zip.files);
  if (entries.length > MAX_ZIP_ENTRIES) throw new Error('문서 안의 파일이 너무 많아 읽지 않았습니다.');
  const tooBig = () => new Error('문서를 풀면 너무 커져서(200MB 넘음) 읽지 않았습니다.');
  // 헤더에 적힌 크기로 먼저 거르고(빠름), 헤더는 위조할 수 있으니 실제로 풀면서 나온 바이트도 센다.
  // 조각 단위로 풀고 바로 버려서, 한도를 넘는 순간 멈추고 메모리에 쌓지 않는다.
  const declared = entries.reduce((n, f) => n + (f._data?.uncompressedSize ?? 0), 0);
  if (declared > MAX_UNZIPPED_BYTES) throw tooBig();
  let total = 0;
  for (const f of entries) {
    if (f.dir) continue;
    await new Promise((resolve, reject) => {
      const stream = f.nodeStream('nodebuffer');
      stream.on('data', (chunk) => {
        total += chunk.length;
        if (total > MAX_UNZIPPED_BYTES) {
          stream.pause();
          reject(tooBig());
        }
      });
      stream.on('end', resolve);
      stream.on('error', () => reject(new Error('문서 파일이 손상됐거나 형식이 올바르지 않습니다.')));
    });
  }
  return zip;
}

// 문서 하나를 읽는 데 1분이 넘으면 멈춘 것으로 보고 오류로 끝낸다
export function extractText(name, buffer) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error('문서를 읽는 데 너무 오래 걸려 멈췄습니다. 더 작은 문서로 나눠 올려 주세요.')), PARSE_TIMEOUT_MS);
  });
  return Promise.race([readText(name, buffer), timeout]).finally(() => clearTimeout(timer));
}

async function readText(name, buffer) {
  const ext = String(name ?? '').toLowerCase().split('.').pop();
  // 압축 문서는 한 번만 열어 검사하고, 그 zip을 그대로 읽는다
  const checked = ['docx', 'pptx', 'xlsx', 'hwpx'].includes(ext) ? await checkZip(buffer) : null;
  switch (ext) {
    case 'md':
    case 'txt':
      return buffer.toString('utf8');
    case 'docx':
      return (await mammoth.extractRawText({ buffer })).value;
    case 'pdf':
      // Chrome(Skia)이 만든 PDF는 한글 글꼴의 띄어쓰기를 U+0001로 적어 두는 경우가 있다. 글자로 쓰이지 않는 제어 문자는 띄어쓰기로 바꾼다
      // Buffer를 그대로 넘기면 어떤 PDF는 앱을 켜고 처음 읽을 때 'bad XRef entry'로 실패한다. Uint8Array로 바꾸면 읽힌다
      return (await pdfParse(Uint8Array.from(buffer))).text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ' ');
    case 'pptx': {
      const zip = checked;
      const slides = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).sort(byNumber);
      const parts = await Promise.all(slides.map(async (f, i) => `## 슬라이드 ${i + 1}\n${xmlText(await zip.file(f).async('string'), 'a:t')}`));
      return parts.join('\n\n');
    }
    case 'xlsx': {
      const zip = checked;
      const shared = zip.file('xl/sharedStrings.xml');
      const strings = shared ? [...(await shared.async('string')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => xmlText(m[1], 't')) : [];
      const sheets = Object.keys(zip.files).filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f)).sort(byNumber);
      const out = [];
      let chars = 0;
      const count = (t) => {
        chars += t.length + 3;
        if (chars > MAX_SHEET_CHARS) throw new Error('엑셀의 글이 너무 많아 읽지 않았습니다. 필요한 시트만 따로 저장해 주세요.');
        return t;
      };
      for (const [i, f] of sheets.entries()) {
        const xml = await zip.file(f).async('string');
        const rows = [...xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((row) =>
          // 빈 칸은 <c r="A1"/>처럼 닫는 태그가 없다. 그대로 두면 다음 칸까지 삼킨다.
          [...row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)]
            .map(([, attrs, inner = '']) => {
              const v = inner.match(/<v>([^<]*)<\/v>/)?.[1];
              const t = inner.match(/<t[^>]*>([^<]*)<\/t>/)?.[1];
              return count(/t="s"/.test(attrs) ? strings[Number(v)] ?? '' : t ?? v ?? '');
            })
            .join(' | '),
        );
        out.push(`## 시트 ${i + 1}\n${rows.join('\n')}`);
      }
      return out.join('\n\n');
    }
    case 'hwpx': {
      const zip = checked;
      const sections = Object.keys(zip.files).filter((f) => /^Contents\/section\d+\.xml$/.test(f)).sort(byNumber);
      const parts = await Promise.all(sections.map(async (f) => xmlText(await zip.file(f).async('string'), 'hp:t')));
      return parts.join('\n\n');
    }
    case 'hwp':
      throw new Error('HWP(구버전) 파일은 아직 읽을 수 없습니다. 한글에서 HWPX나 PDF로 저장해 올려 주세요.');
    default:
      throw new Error(`지원하지 않는 형식입니다: .${ext}`);
  }
}

// 마크다운의 제목·목록·문단을 Word 문서로 옮긴다
// 마크다운 표(| 칸 | 칸 |)는 Word 표로 옮긴다. 구분 줄(|---|)은 건너뛰고 첫 줄을 머리글로 둔다.
export async function markdownToDocx(markdown) {
  const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3];
  const runsOf = (text) =>
    text
      .split(/(\*\*[^*]+\*\*)/)
      .filter(Boolean)
      .map((part) => (part.startsWith('**') ? new TextRun({ text: part.slice(2, -2), bold: true }) : new TextRun(part)));
  const cellsOf = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim().replace(/<br\s*\/?>/gi, ' / '));
  const children = [];
  const lines = markdown.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*\|/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        if (!/^\s*\|?\s*:?-{2,}/.test(lines[i])) rows.push(cellsOf(lines[i]));
        i++;
      }
      i--;
      // 구분선만 있는 표는 건너뛴다 (줄이 없으면 폭이 -Infinity가 된다)
      if (!rows.length) continue;
      const width = Math.max(...rows.map((r) => r.length));
      // 폭은 고정 단위(DXA)로 준다. 비율로 주면 일부 프로그램에서 표가 세로로 찌그러진다. 본문 폭은 약 9000 DXA.
      const col = Math.floor(9000 / width);
      children.push(
        new Table({
          width: { size: col * width, type: WidthType.DXA },
          columnWidths: Array(width).fill(col),
          layout: TableLayoutType.FIXED,
          rows: rows.map(
            (r, ri) =>
              new TableRow({
                tableHeader: ri === 0,
                children: Array.from({ length: width }, (_, ci) =>
                  new TableCell({
                    width: { size: col, type: WidthType.DXA },
                    ...(ri === 0 && { shading: { type: ShadingType.CLEAR, color: 'auto', fill: 'EEEEEE' } }),
                    children: [new Paragraph({ children: ri === 0 ? [new TextRun({ text: r[ci] ?? '', bold: true })] : runsOf(r[ci] ?? '') })],
                  }),
                ),
              }),
          ),
        }),
      );
      continue;
    }
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) children.push(new Paragraph({ text: h[2], heading: HEADINGS[h[1].length - 1] }));
    else {
      const li = line.match(/^\s*[-*]\s+(.*)$/);
      if (li) children.push(new Paragraph({ children: runsOf(li[1]), bullet: { level: 0 } }));
      else children.push(new Paragraph({ children: runsOf(line) }));
    }
  }
  return Packer.toBuffer(new Document({ sections: [{ children }] }));
}

// 리뷰 의견 목록을 판정별 표로 만든 Word 문서
// applied: 반영한 의견 id 목록 (수정본을 만든 뒤에만 있다), skipNotes: 의견 id → 미반영 사유
export async function reviewItemsToDocx({ docName, reviewers = [], items = [], applied = null, skipNotes = {} }) {
  const appliedSet = Array.isArray(applied) ? new Set(applied) : null;
  const notes = skipNotes && typeof skipNotes === 'object' ? skipNotes : {};
  const withStatus = Boolean(appliedSet) || Object.keys(notes).length > 0;
  const statusOf = (it) => {
    const note = Object.hasOwn(notes, it.id) && typeof notes[it.id] === 'string' ? notes[it.id] : '';
    // 수정본 전에는 사유를 적은 의견만 '미반영'으로 적는다 (나머지는 아직 정하지 않음)
    if (!appliedSet) return note ? `미반영 — ${note}` : '';
    return appliedSet.has(it.id) ? '반영' : `미반영${note ? ` — ${note}` : ''}`;
  };
  const who = (key) => {
    const r = reviewers.find((x) => x.key === key);
    return r ? `${r.label}${r.persona?.name ? ` · ${r.persona.name}` : ''}` : key;
  };
  const cell = (text, { bold = false, width, fill } = {}) =>
    new TableCell({
      width: { size: width, type: WidthType.PERCENTAGE },
      ...(fill && { shading: { type: ShadingType.CLEAR, color: 'auto', fill } }),
      children: [new Paragraph({ children: [new TextRun({ text: String(text ?? ''), bold, size: 19 })] })],
    });
  const COLS = withStatus
    ? [
        ['위치', 14],
        ['의견', 40],
        ['낸 AI', 14],
        ['공통 지적', 8],
        ['반영 여부 · 사유', 24],
      ]
    : [
        ['위치', 18],
        ['의견', 52],
        ['낸 AI', 18],
        ['공통 지적', 12],
      ];
  const children = [
    new Paragraph({ text: `${docName} 리뷰 의견`, heading: HeadingLevel.HEADING_1 }),
    new Paragraph({ text: `리뷰어 ${reviewers.length}명 · 의견 ${items.length}개 · ${new Date().toLocaleDateString('ko-KR')}` }),
  ];
  for (const sev of ['중요', '보통', '제안']) {
    const group = items.filter((it) => it.severity === sev);
    if (!group.length) continue;
    children.push(new Paragraph({ text: `${sev} (${group.length}개)`, heading: HeadingLevel.HEADING_2 }));
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows: [
          new TableRow({ tableHeader: true, children: COLS.map(([t, w]) => cell(t, { bold: true, width: w, fill: 'EEEEEE' })) }),
          ...group.map(
            (it) =>
              new TableRow({
                children: [
                  cell(it.location || '전체', { width: COLS[0][1] }),
                  cell(it.text, { width: COLS[1][1] }),
                  cell(who(it.reviewer), { width: COLS[2][1] }),
                  cell(it.common ? '공통' : '', { width: COLS[3][1] }),
                  ...(withStatus ? [cell(statusOf(it), { width: COLS[4][1] })] : []),
                ],
              }),
          ),
        ],
      }),
    );
  }
  return Packer.toBuffer(new Document({ sections: [{ children }] }));
}
