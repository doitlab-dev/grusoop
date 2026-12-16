// 업무 도구 연동: Confluence·Jira(Atlassian), Notion에서 문서를 가져오고 결과를 내보낸다.
// 토큰은 이 PC의 ~/.ai-council/integrations.json에만 두고, 화면에는 설정 여부만 알려 준다.
import { getIntegrations, saveIntegrations } from './store.mjs';

// 화면에 보여 줄 설정 상태 (토큰은 돌려주지 않는다)
export async function integrationStatus() {
  const c = await getIntegrations();
  return {
    atlassian: c.atlassian ? { site: c.atlassian.site, email: c.atlassian.email } : null,
    notion: c.notion ? { connected: true } : null,
  };
}

// 비어 있는 값은 기존 값을 유지한다 (토큰을 다시 입력하지 않고 주소만 바꿀 때)
export async function updateIntegrations({ atlassian, notion }) {
  const c = await getIntegrations();
  if (atlassian === null) delete c.atlassian;
  else if (atlassian) {
    const site = siteOrigin(atlassian.site ?? c.atlassian?.site);
    const email = String(atlassian.email ?? c.atlassian?.email ?? '').trim();
    // 주소가 바뀌면 저장된 토큰을 새 주소로 보내지 않는다 (다시 입력해야 한다)
    const sameSite = c.atlassian?.site && site === c.atlassian.site;
    const token = String(atlassian.token || (sameSite ? c.atlassian.token : '') || '').trim();
    if (!site || !email || !token) throw new Error(c.atlassian?.token && !sameSite && site ? 'Atlassian 주소를 바꿨으면 API 토큰도 다시 입력하세요.' : 'Atlassian 주소, 이메일, API 토큰을 모두 입력하세요.');
    c.atlassian = { site, email, token };
    await atlassianFetch(c.atlassian, '/rest/api/3/myself');
  }
  if (notion === null) delete c.notion;
  else if (notion) {
    const token = String(notion.token || c.notion?.token || '').trim();
    if (!token) throw new Error('Notion 통합 토큰을 입력하세요.');
    c.notion = { token };
    await notionFetch(c.notion, '/users/me');
  }
  await saveIntegrations(c);
  return integrationStatus();
}

// 토큰을 보내는 주소라 https만 받는다
function siteOrigin(value) {
  try {
    const u = new URL(/^https?:\/\//.test(String(value)) ? value : `https://${value}`);
    if (u.protocol !== 'https:' || u.username || u.password) return '';
    return u.origin;
  } catch {
    return '';
  }
}

async function readError(res) {
  const body = await res.text().catch(() => '');
  try {
    const j = JSON.parse(body);
    return j.message || j.errorMessages?.join(' ') || Object.values(j.errors ?? {}).join(' ') || j.title || body.slice(0, 200);
  } catch {
    return body.slice(0, 200);
  }
}

async function atlassianFetch(cfg, path, init = {}) {
  const res = await fetch(`${cfg.site}${path}`, {
    ...init,
    headers: {
      Authorization: `Basic ${Buffer.from(`${cfg.email}:${cfg.token}`).toString('base64')}`,
      Accept: 'application/json',
      ...(init.body && { 'Content-Type': 'application/json' }),
      ...init.headers,
    },
  });
  if (!res.ok) {
    const why = res.status === 401 ? '이메일이나 API 토큰이 맞지 않습니다.' : res.status === 404 ? '찾을 수 없거나 볼 권한이 없습니다.' : await readError(res);
    throw new Error(`Atlassian 요청 실패 (${res.status}): ${why}`);
  }
  return res.status === 204 ? null : res.json();
}

async function notionFetch(cfg, path, init = {}) {
  const res = await fetch(`https://api.notion.com/v1${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Notion-Version': '2022-06-28',
      ...(init.body && { 'Content-Type': 'application/json' }),
      ...init.headers,
    },
  });
  if (!res.ok) {
    const why = res.status === 401 ? '토큰이 맞지 않습니다.' : res.status === 404 ? '페이지를 찾을 수 없습니다. 페이지의 연결(Connections)에 통합을 추가했는지 확인하세요.' : await readError(res);
    throw new Error(`Notion 요청 실패 (${res.status}): ${why}`);
  }
  return res.json();
}

async function need(kind) {
  const c = await getIntegrations();
  if (!c[kind]) throw new Error(`${kind === 'notion' ? 'Notion' : 'Atlassian'} 연동이 설정되지 않았습니다. 설정 > 업무 도구 연동에서 설정하세요.`);
  return c[kind];
}

// ---------- 가져오기 ----------

// 링크 종류를 알아내 문서 이름과 본문(글)을 돌려준다
export async function importFromUrl(raw) {
  let url;
  try {
    url = new URL(String(raw).trim());
  } catch {
    throw new Error('링크 형식이 아닙니다.');
  }
  if (/notion\.(so|site)$/.test(url.hostname)) return importNotion(url);
  // 주소에서 꺼낸 값은 API 경로에 들어가므로 형식을 확인한다 (../ 등으로 다른 API를 부르지 못하게)
  const confluenceId = url.pathname.match(/\/pages\/(\d+)/)?.[1] ?? url.searchParams.get('pageId');
  if (confluenceId) {
    if (!/^\d+$/.test(confluenceId)) throw new Error('Confluence 페이지 번호가 올바르지 않습니다.');
    return importConfluence(confluenceId);
  }
  const issueKey = url.pathname.match(/\/browse\/([A-Z][A-Z0-9_]+-\d+)/)?.[1] ?? url.searchParams.get('selectedIssue');
  if (issueKey) {
    if (!/^[A-Z][A-Z0-9_]+-\d+$/i.test(issueKey)) throw new Error('Jira 이슈 키가 올바르지 않습니다.');
    return importJira(issueKey);
  }
  throw new Error('Confluence 페이지, Jira 이슈, Notion 페이지 링크만 가져올 수 있습니다.');
}

async function importConfluence(id) {
  const cfg = await need('atlassian');
  const page = await atlassianFetch(cfg, `/wiki/api/v2/pages/${id}?body-format=storage`);
  return { name: page.title, text: `# ${page.title}\n\n${htmlToText(page.body?.storage?.value ?? '')}`, source: 'confluence' };
}

async function importJira(key) {
  const cfg = await need('atlassian');
  const issue = await atlassianFetch(cfg, `/rest/api/3/issue/${key}?fields=summary,description,comment,issuetype,status`);
  const f = issue.fields;
  const comments = (f.comment?.comments ?? []).map((c) => `- ${c.author?.displayName ?? ''}: ${adfToText(c.body).trim()}`);
  const text = [
    `# ${key} ${f.summary}`,
    `유형: ${f.issuetype?.name ?? ''} · 상태: ${f.status?.name ?? ''}`,
    '',
    adfToText(f.description),
    comments.length ? `\n## 댓글\n${comments.join('\n')}` : '',
  ].join('\n');
  return { name: `${key} ${f.summary}`, text, source: 'jira' };
}

async function importNotion(url) {
  const cfg = await need('notion');
  const id = notionId(url.pathname + url.search);
  if (!id) throw new Error('Notion 페이지 ID를 링크에서 찾지 못했습니다.');
  const page = await notionFetch(cfg, `/pages/${id}`);
  const titleProp = Object.values(page.properties ?? {}).find((p) => p.type === 'title');
  const title = richText(titleProp?.title) || '제목 없음';
  const body = await notionBlocksText(cfg, id, 0);
  return { name: title, text: `# ${title}\n\n${body}`, source: 'notion' };
}

function notionId(s) {
  const m = s.replace(/-/g, '').match(/([0-9a-f]{32})(?![0-9a-f])/i);
  return m?.[1] ?? null;
}

const richText = (list = []) => list.map((t) => t.plain_text ?? '').join('');

async function notionBlocksText(cfg, id, depth) {
  const lines = [];
  let cursor;
  do {
    const r = await notionFetch(cfg, `/blocks/${id}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ''}`);
    for (const b of r.results) {
      const v = b[b.type] ?? {};
      const t = richText(v.rich_text);
      const pad = '  '.repeat(depth);
      switch (b.type) {
        case 'heading_1': lines.push(`\n# ${t}`); break;
        case 'heading_2': lines.push(`\n## ${t}`); break;
        case 'heading_3': lines.push(`\n### ${t}`); break;
        case 'bulleted_list_item': lines.push(`${pad}- ${t}`); break;
        case 'numbered_list_item': lines.push(`${pad}1. ${t}`); break;
        case 'to_do': lines.push(`${pad}- [${v.checked ? 'x' : ' '}] ${t}`); break;
        case 'table_row': lines.push(`| ${(v.cells ?? []).map(richText).join(' | ')} |`); break;
        case 'child_page': lines.push(`\n(하위 페이지: ${v.title})`); break;
        default: if (t) lines.push(`${pad}${t}`);
      }
      // 표·토글·목록 안쪽은 3단계까지 읽는다
      if (b.has_children && depth < 3 && b.type !== 'child_page') lines.push(await notionBlocksText(cfg, b.id, depth + 1));
    }
    cursor = r.has_more ? r.next_cursor : null;
  } while (cursor);
  return lines.join('\n');
}

// Confluence 저장 형식(HTML)을 읽기 좋은 글로
function htmlToText(html) {
  return html
    .replace(/<h([1-6])[^>]*>/gi, (_m, n) => `\n${'#'.repeat(Math.min(Number(n), 3))} `)
    .replace(/<\/h[1-6]>/gi, '\n')
    .replace(/<li[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|tr|ul|ol|table)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Jira 설명(ADF)을 글로
function adfToText(node) {
  if (!node) return '';
  if (node.type === 'text') return node.text ?? '';
  const inner = (node.content ?? []).map(adfToText).join(node.type === 'doc' ? '\n' : '');
  switch (node.type) {
    case 'heading': return `\n${'#'.repeat(Math.min(node.attrs?.level ?? 2, 3))} ${inner}\n`;
    case 'paragraph': return `${inner}\n`;
    case 'listItem': return `- ${inner}`;
    case 'hardBreak': return '\n';
    case 'tableCell':
    case 'tableHeader': return `${inner.trim()} | `;
    case 'tableRow': return `| ${inner}\n`;
    default: return inner;
  }
}

// ---------- 내보내기 ----------

// 마크다운을 줄 단위 블록으로 (제목, 목록, 표, 문단). 세 도구로 내보낼 때 같이 쓴다.
function mdBlocks(markdown) {
  const blocks = [];
  const lines = markdown.replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) {
      blocks.push({ type: 'heading', level: Math.min(h[1].length, 3), text: h[2] });
      continue;
    }
    const li = line.match(/^\s*(?:[-*]|\d+[.)])\s+(.*)$/);
    if (li) {
      blocks.push({ type: /^\s*\d/.test(line) ? 'number' : 'bullet', text: li[1] });
      continue;
    }
    if (/^\s*\|/.test(line)) {
      const rows = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) {
        if (!/^\s*\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim()));
        i++;
      }
      i--;
      // 구분선만 있는 표는 넣지 않는다 (줄이 없으면 표 폭 계산이 깨진다)
      if (rows.length) blocks.push({ type: 'table', rows });
      continue;
    }
    blocks.push({ type: 'paragraph', text: line });
  }
  return blocks;
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const inlineHtml = (s) => esc(s).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

function markdownToStorage(markdown) {
  const out = [];
  let list = null;
  const close = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  for (const b of mdBlocks(markdown)) {
    const tag = b.type === 'bullet' ? 'ul' : b.type === 'number' ? 'ol' : null;
    if (tag !== list) {
      close();
      if (tag) {
        out.push(`<${tag}>`);
        list = tag;
      }
    }
    if (b.type === 'heading') out.push(`<h${b.level}>${inlineHtml(b.text)}</h${b.level}>`);
    else if (tag) out.push(`<li>${inlineHtml(b.text)}</li>`);
    else if (b.type === 'table') {
      out.push(`<table><tbody>${b.rows.map((r, i) => `<tr>${r.map((c) => (i === 0 ? `<th>${inlineHtml(c)}</th>` : `<td>${inlineHtml(c)}</td>`)).join('')}</tr>`).join('')}</tbody></table>`);
    } else out.push(`<p>${inlineHtml(b.text)}</p>`);
  }
  close();
  return out.join('');
}

// Confluence: 상위 페이지 링크 아래에 새 페이지로 만든다
export async function exportConfluence({ parentUrl, title, markdown }) {
  const cfg = await need('atlassian');
  let parentId = String(parentUrl ?? '').match(/\/pages\/(\d+)/)?.[1];
  if (!parentId) {
    try {
      parentId = new URL(String(parentUrl ?? '').trim()).searchParams.get('pageId');
    } catch {
      parentId = null;
    }
  }
  if (!parentId || !/^\d+$/.test(parentId)) throw new Error('상위 Confluence 페이지 링크를 넣으세요.');
  const parent = await atlassianFetch(cfg, `/wiki/api/v2/pages/${parentId}`);
  const page = await atlassianFetch(cfg, '/wiki/api/v2/pages', {
    method: 'POST',
    body: JSON.stringify({
      spaceId: parent.spaceId,
      parentId,
      status: 'current',
      title: title.slice(0, 250),
      body: { representation: 'storage', value: markdownToStorage(markdown) },
    }),
  });
  return { url: `${cfg.site}/wiki${page._links?.webui ?? ''}` };
}

const adfText = (text) => [{ type: 'text', text: String(text).slice(0, 30000) }];

function markdownToAdf(markdown) {
  const content = [];
  for (const b of mdBlocks(markdown)) {
    if (b.type === 'heading') content.push({ type: 'heading', attrs: { level: b.level }, content: adfText(b.text) });
    else if (b.type === 'bullet' || b.type === 'number') {
      const listType = b.type === 'bullet' ? 'bulletList' : 'orderedList';
      const last = content.at(-1);
      const item = { type: 'listItem', content: [{ type: 'paragraph', content: adfText(b.text) }] };
      if (last?.type === listType) last.content.push(item);
      else content.push({ type: listType, content: [item] });
    } else if (b.type === 'table') content.push(...b.rows.map((r) => ({ type: 'paragraph', content: adfText(r.join(' | ')) })));
    else content.push({ type: 'paragraph', content: adfText(b.text) });
  }
  return { type: 'doc', version: 1, content: content.length ? content : [{ type: 'paragraph', content: [] }] };
}

export async function jiraIssueTypes(projectKey) {
  const cfg = await need('atlassian');
  const key = String(projectKey ?? '').trim().toUpperCase();
  if (!key) return [];
  const r = await atlassianFetch(cfg, `/rest/api/3/issue/createmeta/${encodeURIComponent(key)}/issuetypes`);
  return (r.issueTypes ?? r.values ?? []).filter((t) => !t.subtask).map((t) => ({ id: t.id, name: t.name }));
}

// Jira: 할 일 목록을 티켓으로 만든다 (항목마다 티켓 하나)
export async function exportJira({ projectKey, issueTypeId, items = [], description = '' }) {
  const cfg = await need('atlassian');
  const key = String(projectKey ?? '').trim().toUpperCase();
  if (!key || !issueTypeId) throw new Error('Jira 프로젝트와 이슈 유형을 고르세요.');
  const list = items.map((s) => String(s).trim()).filter(Boolean);
  if (!list.length) throw new Error('만들 티켓이 없습니다.');
  const created = [];
  for (const summary of list) {
    // 중간에 실패해도 이미 만든 티켓은 알려 준다 (다시 시도할 때 같은 티켓을 또 만들지 않게)
    let r;
    try {
      r = await atlassianFetch(cfg, '/rest/api/3/issue', {
        method: 'POST',
        body: JSON.stringify({
          fields: {
            project: { key },
            issuetype: { id: issueTypeId },
            summary: summary.replace(/\s+/g, ' ').slice(0, 250),
            description: markdownToAdf(description || summary),
          },
        }),
      });
    } catch (err) {
      if (!created.length) throw err;
      return { created, error: `${created.length}개를 만든 뒤 '${summary.slice(0, 40)}'에서 멈췄습니다. ${err?.message ?? err}` };
    }
    created.push({ key: r.key, url: `${cfg.site}/browse/${r.key}`, summary });
  }
  return { created };
}

// Notion 글자 조각은 2,000자까지라 나눠 담는다
const notionText = (text) => {
  const s = String(text);
  const parts = [];
  for (let i = 0; i < s.length; i += 2000) parts.push({ type: 'text', text: { content: s.slice(i, i + 2000) } });
  return parts.length ? parts : [{ type: 'text', text: { content: '' } }];
};

function markdownToNotion(markdown) {
  return mdBlocks(markdown).flatMap((b) => {
    if (b.type === 'heading') {
      const t = `heading_${b.level}`;
      return [{ object: 'block', type: t, [t]: { rich_text: notionText(b.text) } }];
    }
    if (b.type === 'bullet') return [{ object: 'block', type: 'bulleted_list_item', bulleted_list_item: { rich_text: notionText(b.text) } }];
    if (b.type === 'number') return [{ object: 'block', type: 'numbered_list_item', numbered_list_item: { rich_text: notionText(b.text) } }];
    if (b.type === 'table') {
      const width = Math.max(...b.rows.map((r) => r.length));
      return [
        {
          object: 'block',
          type: 'table',
          table: {
            table_width: width,
            has_column_header: true,
            has_row_header: false,
            children: b.rows.map((r) => ({
              object: 'block',
              type: 'table_row',
              table_row: { cells: Array.from({ length: width }, (_, i) => notionText(r[i] ?? '')) },
            })),
          },
        },
      ];
    }
    return [{ object: 'block', type: 'paragraph', paragraph: { rich_text: notionText(b.text) } }];
  });
}

// Notion: 상위 페이지 아래에 새 페이지로 만든다 (블록은 한 번에 100개까지라 나눠 붙인다)
export async function exportNotion({ parentUrl, title, markdown }) {
  const cfg = await need('notion');
  const parentId = notionId(String(parentUrl ?? ''));
  if (!parentId) throw new Error('상위 Notion 페이지 링크를 넣으세요.');
  const blocks = markdownToNotion(markdown);
  const page = await notionFetch(cfg, '/pages', {
    method: 'POST',
    body: JSON.stringify({
      parent: { page_id: parentId },
      properties: { title: { title: notionText(title.slice(0, 200)) } },
      children: blocks.slice(0, 100),
    }),
  });
  for (let i = 100; i < blocks.length; i += 100) {
    await notionFetch(cfg, `/blocks/${page.id}/children`, { method: 'PATCH', body: JSON.stringify({ children: blocks.slice(i, i + 100) }) });
  }
  return { url: page.url };
}
