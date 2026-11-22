// 업로드된 문서에서 텍스트를 꺼내고, 수정본을 DOCX로 만든다
import { createRequire } from 'node:module';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import { Document, HeadingLevel, Packer, Paragraph, ShadingType, Table, TableCell, TableRow, TextRun, WidthType } from 'docx';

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

export async function extractText(name, buffer) {
  const ext = name.toLowerCase().split('.').pop();
  switch (ext) {
    case 'md':
    case 'txt':
      return buffer.toString('utf8');
    case 'docx':
      return (await mammoth.extractRawText({ buffer })).value;
    case 'pdf':
      return (await pdfParse(buffer)).text;
    case 'pptx': {
      const zip = await JSZip.loadAsync(buffer);
      const slides = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f)).sort(byNumber);
      const parts = await Promise.all(slides.map(async (f, i) => `## 슬라이드 ${i + 1}\n${xmlText(await zip.file(f).async('string'), 'a:t')}`));
      return parts.join('\n\n');
    }
    case 'xlsx': {
      const zip = await JSZip.loadAsync(buffer);
      const shared = zip.file('xl/sharedStrings.xml');
      const strings = shared ? [...(await shared.async('string')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => xmlText(m[1], 't')) : [];
      const sheets = Object.keys(zip.files).filter((f) => /^xl\/worksheets\/sheet\d+\.xml$/.test(f)).sort(byNumber);
      const out = [];
      for (const [i, f] of sheets.entries()) {
        const xml = await zip.file(f).async('string');
        const rows = [...xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((row) =>
          [...row[1].matchAll(/<c([^>]*)>(?:[\s\S]*?<v>([^<]*)<\/v>)?(?:[\s\S]*?<t[^>]*>([^<]*)<\/t>)?[\s\S]*?<\/c>/g)]
            .map(([, attrs, v, t]) => (/t="s"/.test(attrs) ? strings[Number(v)] ?? '' : t ?? v ?? ''))
            .join(' | '),
        );
        out.push(`## 시트 ${i + 1}\n${rows.join('\n')}`);
      }
      return out.join('\n\n');
    }
    case 'hwpx': {
      const zip = await JSZip.loadAsync(buffer);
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
export async function markdownToDocx(markdown) {
  const HEADINGS = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3];
  const children = markdown.split('\n').map((line) => {
    const h = line.match(/^(#{1,3})\s+(.*)$/);
    if (h) return new Paragraph({ text: h[2], heading: HEADINGS[h[1].length - 1] });
    const li = line.match(/^\s*[-*]\s+(.*)$/);
    if (li) return new Paragraph({ text: li[1], bullet: { level: 0 } });
    const runs = line.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((part) =>
      part.startsWith('**') ? new TextRun({ text: part.slice(2, -2), bold: true }) : new TextRun(part),
    );
    return new Paragraph({ children: runs });
  });
  return Packer.toBuffer(new Document({ sections: [{ children }] }));
}

// 리뷰 의견 목록을 판정별 표로 만든 Word 문서
export async function reviewItemsToDocx({ docName, reviewers = [], items = [] }) {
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
  const COLS = [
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
                children: [cell(it.location || '전체', { width: 18 }), cell(it.text, { width: 52 }), cell(who(it.reviewer), { width: 18 }), cell(it.common ? '공통' : '', { width: 12 })],
              }),
          ),
        ],
      }),
    );
  }
  return Packer.toBuffer(new Document({ sections: [{ children }] }));
}
