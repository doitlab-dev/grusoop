// 결과를 PDF로 저장: 마크다운을 화면과 같은 서식의 HTML로 만들어
// 데스크톱 앱은 숨은 창에서 PDF로 바로 저장하고, 브라우저는 인쇄 창(PDF로 저장)을 연다.
import { renderToStaticMarkup } from 'react-dom/server';
import { SafeMarkdown as Markdown } from './components/SafeMarkdown';
import { desktop } from './desktop';

// 지금 화면에 쓰인 스타일(디자인 시스템 포함)을 그대로 가져간다
function pageCss() {
  let css = '';
  for (const sheet of [...document.styleSheets]) {
    try {
      for (const rule of [...sheet.cssRules]) css += `${rule.cssText}\n`;
    } catch {
      // 다른 곳에서 불러온 스타일은 읽을 수 없어 건너뛴다
    }
  }
  return css;
}

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export function pdfHtml(title: string, markdown: string) {
  const body = renderToStaticMarkup(<Markdown>{markdown}</Markdown>);
  return `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${escape(title)}</title>
<style>${pageCss()}</style>
<style>
@page { size: A4; margin: 18mm 16mm; }
html { color-scheme: light !important; }
html, body { background: #ffffff !important; }
body { margin: 0; font-family: -apple-system, 'Apple SD Gothic Neo', 'Malgun Gothic', 'Noto Sans KR', sans-serif; font-size: 11pt; line-height: 1.7; color: #18181b; }
.pdf-title { font-size: 20pt; font-weight: 700; margin: 0 0 4mm; }
.pdf-meta { color: #6b6b73; font-size: 9pt; margin-bottom: 8mm; }
table { border-collapse: collapse; width: 100%; }
th, td { border: 1px solid #d4d4d8; padding: 4px 8px; vertical-align: top; }
pre, code { white-space: pre-wrap; word-break: break-word; }
h1, h2, h3 { break-after: avoid; }
tr, img { break-inside: avoid; }
</style></head><body>
<h1 class="pdf-title">${escape(title)}</h1>
<div class="pdf-meta">Grusoop · ${new Date().toLocaleString('ko-KR')}</div>
${body}
</body></html>`;
}

// 파일 이름에 쓸 수 없는 문자(경로 구분자, Windows 금지 문자, 제어 문자)를 바꾼다
// eslint-disable-next-line no-control-regex
const safeName = (name: string) => name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').trim().slice(0, 120) || 'Grusoop';

export async function downloadPdf(title: string, markdown: string, fileName: string) {
  const html = pdfHtml(title, markdown);
  if (desktop?.savePdf) {
    const name = safeName(fileName.replace(/\.pdf$/i, ''));
    await desktop.savePdf(html, `${name}.pdf`);
    return;
  }
  const w = window.open('', '_blank');
  if (!w) throw new Error('새 창이 막혀 있습니다. 팝업을 허용한 뒤 다시 시도하세요.');
  w.document.write(html);
  w.document.close();
  // onload가 오지 않는 브라우저도 있어 잠시 뒤에도 부르되, 인쇄 창은 한 번만 연다
  let printed = false;
  const print = () => {
    if (printed) return;
    printed = true;
    w.print();
  };
  w.onload = print;
  setTimeout(print, 600);
}
