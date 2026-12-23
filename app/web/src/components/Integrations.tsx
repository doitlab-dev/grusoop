// 업무 도구 연동 설정: 서비스별로 할 수 있는 일과 연결 상태를 보여 주고, 토큰 만드는 순서를 안내한다.
import { useEffect, useState, type ReactNode } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { HStack } from '@astryxdesign/core/HStack';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import { AtSymbolIcon, GlobeAltIcon, KeyIcon, ListBulletIcon } from '@heroicons/react/24/outline';
import { api, type IntegrationStatus } from '../api';
import { ActionRow, SettingsCard, SettingsRow } from './SettingsDialog';

type Tool = 'confluence' | 'jira' | 'notion';
type Kind = 'atlassian' | 'notion';

const CONTROL_WIDTH = 240;
const ATLASSIAN_TOKENS = 'https://id.atlassian.com/manage-profile/security/api-tokens';
const NOTION_CONNECTIONS = 'https://app.notion.com/developers/connections';

// 서비스 로고 (Simple Icons, CC0)
const LOGOS: Record<Tool, { color: string; path: string }> = {
  confluence: { color: '#1868DB', path: 'M.87 18.257c-.248.382-.53.875-.763 1.245a.764.764 0 0 0 .255 1.04l4.965 3.054a.764.764 0 0 0 1.058-.26c.199-.332.454-.763.733-1.221 1.967-3.247 3.945-2.853 7.508-1.146l4.957 2.337a.764.764 0 0 0 1.028-.382l2.364-5.346a.764.764 0 0 0-.382-1 599.851 599.851 0 0 1-4.965-2.361C10.911 10.97 5.224 11.185.87 18.257zM23.131 5.743c.249-.405.531-.875.764-1.25a.764.764 0 0 0-.256-1.034L18.675.404a.764.764 0 0 0-1.058.26c-.195.335-.451.763-.734 1.225-1.966 3.246-3.945 2.85-7.508 1.146L4.437.694a.764.764 0 0 0-1.027.382L1.046 6.422a.764.764 0 0 0 .382 1c1.039.49 3.105 1.467 4.965 2.361 6.698 3.246 12.392 3.029 16.738-4.04z' },
  jira: { color: '#1868DB', path: 'M11.571 11.513H0a5.218 5.218 0 0 0 5.232 5.215h2.13v2.057A5.215 5.215 0 0 0 12.575 24V12.518a1.005 1.005 0 0 0-1.005-1.005zm5.723-5.756H5.736a5.215 5.215 0 0 0 5.215 5.214h2.129v2.058a5.218 5.218 0 0 0 5.215 5.214V6.758a1.001 1.001 0 0 0-1.001-1.001zM23.013 0H11.455a5.215 5.215 0 0 0 5.215 5.215h2.129v2.057A5.215 5.215 0 0 0 24 12.483V1.005A1.001 1.001 0 0 0 23.013 0Z' },
  notion: { color: 'currentColor', path: 'M4.459 4.208c.746.606 1.026.56 2.428.466l13.215-.793c.28 0 .047-.28-.046-.326L17.86 1.968c-.42-.326-.981-.7-2.055-.607L3.01 2.295c-.466.046-.56.28-.374.466zm.793 3.08v13.904c0 .747.373 1.027 1.214.98l14.523-.84c.841-.046.935-.56.935-1.167V6.354c0-.606-.233-.933-.748-.887l-15.177.887c-.56.047-.747.327-.747.933zm14.337.745c.093.42 0 .84-.42.888l-.7.14v10.264c-.608.327-1.168.514-1.635.514-.748 0-.935-.234-1.495-.933l-4.577-7.186v6.952L12.21 19s0 .84-1.168.84l-3.222.186c-.093-.186 0-.653.327-.746l.84-.233V9.854L7.822 9.76c-.094-.42.14-1.026.793-1.073l3.456-.233 4.764 7.279v-6.44l-1.215-.139c-.093-.514.28-.887.747-.933zM1.936 1.035l13.31-.98c1.634-.14 2.055-.047 3.082.7l4.249 2.986c.7.513.934.653.934 1.213v16.378c0 1.026-.373 1.634-1.68 1.726l-15.458.934c-.98.047-1.448-.093-1.962-.747l-3.129-4.06c-.56-.747-.793-1.306-.793-1.96V2.667c0-.839.374-1.54 1.447-1.632z' },
};

const TOOLS: { id: Tool; name: string; pull: string; push: string }[] = [
  { id: 'confluence', name: 'Confluence', pull: '페이지 링크로 기획서를 리뷰·토론 자료로', push: '결과를 새 페이지로' },
  { id: 'jira', name: 'Jira', pull: '이슈 링크로 내용과 댓글을 자료로', push: '토론의 다음 할 일을 티켓으로' },
  { id: 'notion', name: 'Notion', pull: '페이지 링크로 기획서를 리뷰·토론 자료로', push: '결과를 새 페이지로' },
];

type State = { label: string; color: 'green' | 'gray' | 'orange' | 'red' };

function toolState(tool: Tool, status: IntegrationStatus): State {
  const conn = tool === 'notion' ? status.notion : status.atlassian;
  if (!conn) return { label: '연결 안 됨', color: 'gray' };
  if (!conn.check) return { label: '확인 전', color: 'gray' };
  if (conn.check.error) return { label: '연결 오류', color: 'red' };
  if (tool === 'notion') return status.notion?.check?.pages === false ? { label: '페이지 연결 필요', color: 'orange' } : { label: '연결됨', color: 'green' };
  const ok = status.atlassian?.check?.[tool];
  return ok ? { label: '연결됨', color: 'green' } : ok === false ? { label: '사용 불가', color: 'orange' } : { label: '확인 전', color: 'gray' };
}

function ToolLogo({ tool }: { tool: Tool }) {
  const { color, path } = LOGOS[tool];
  return (
    <svg viewBox="0 0 24 24" width={20} height={20} fill={color} aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

function ToolTile({ tool, status }: { tool: (typeof TOOLS)[number]; status: IntegrationStatus | null }) {
  const state = status && toolState(tool.id, status);
  return (
    <Card padding={4} width="100%" variant="muted">
      <VStack gap={2}>
        <HStack gap={2} align="center" wrap="wrap">
          <ToolLogo tool={tool.id} />
          <Text type="label">{tool.name}</Text>
          {state && <Token label={state.label} size="sm" color={state.color} />}
        </HStack>
        <Text type="supporting" color="secondary">
          가져오기: {tool.pull}
        </Text>
        <Text type="supporting" color="secondary">
          내보내기: {tool.push}
        </Text>
      </VStack>
    </Card>
  );
}

function GuideRow({ url, button, children }: { url: string; button: string; children: ReactNode }) {
  return (
    <SettingsRow
      title="토큰 만드는 순서"
      icon={ListBulletIcon}
      control={<Button label={button} variant="secondary" size="sm" onClick={() => window.open(url, '_blank', 'noopener')} />}
      detail={<ol className="tool-steps">{children}</ol>}
    />
  );
}

type Result = { status: 'success' | 'warning' | 'error'; title: string; description?: string; at?: string };

// 접속해 본 결과를 한 문장으로
function describe(kind: Kind, s: IntegrationStatus): Result | null {
  const check = s[kind]?.check;
  if (!check) return null;
  if (check.error) return { status: 'error', title: '연결을 확인하지 못했습니다', description: check.error };
  if (kind === 'notion') {
    const n = s.notion?.check;
    const title = n?.workspace ? `Notion '${n.workspace}' 워크스페이스에 연결됐습니다` : 'Notion에 연결됐습니다';
    return n?.pages === false
      ? { status: 'warning', title: '토큰은 확인됐습니다. 이제 쓸 페이지에 연결을 추가하세요', description: `${n.workspace ? `'${n.workspace}'에서 ` : ''}아직 볼 수 있는 페이지가 없습니다. 위 3번을 한 뒤 '연결 확인'을 눌러 주세요. 방금 추가했다면 반영될 때까지 시간이 걸릴 수 있습니다.` }
      : { status: 'success', title };
  }
  const a = s.atlassian?.check;
  const title = `${a?.account || s.atlassian?.email} 계정으로 연결됐습니다`;
  const missing = [a?.jira === false && 'Jira', a?.confluence === false && 'Confluence'].filter(Boolean);
  if (missing.length) return { status: 'warning', title, description: `이 계정으로는 ${missing.join(', ')}를 쓸 수 없습니다. 회사에서 쓰지 않는 도구라면 그대로 두어도 됩니다.` };
  const unknown = [a?.jira === null && 'Jira', a?.confluence === null && 'Confluence'].filter(Boolean);
  return unknown.length ? { status: 'warning', title, description: `${unknown.join(', ')}는 지금 응답하지 않아 확인하지 못했습니다. 잠시 뒤 '연결 확인'을 눌러 주세요.` } : { status: 'success', title };
}

export function IntegrationsPanel() {
  const [status, setStatus] = useState<IntegrationStatus | null>(null);
  const [site, setSite] = useState('');
  const [email, setEmail] = useState('');
  const [atlToken, setAtlToken] = useState('');
  const [notionToken, setNotionToken] = useState('');
  const [results, setResults] = useState<Partial<Record<Kind, Result | null>>>({});

  const show = (kind: Kind, result: Result | null) => setResults((r) => ({ ...r, [kind]: result }));
  // 다시 확인해도 결과가 같으면 눌린 줄 모르므로, 방금 확인한 시각을 같이 보여 준다
  const showNow = (kind: Kind, result: Result | null) => show(kind, result && { ...result, at: new Date().toLocaleTimeString('ko-KR') });

  useEffect(() => {
    api
      .integrations()
      .then((s) => {
        setStatus(s);
        setSite(s.atlassian?.site ?? '');
        setEmail(s.atlassian?.email ?? '');
        // 지난번 확인에서 거절당했으면 이유를 바로 보여 준다
        for (const kind of ['atlassian', 'notion'] as const) if (s[kind]?.check?.error) show(kind, describe(kind, s));
      })
      .catch((e) => show('atlassian', { status: 'error', title: '연동 설정을 불러오지 못했습니다', description: e instanceof Error ? e.message : String(e) }));
  }, []);

  async function run(kind: Kind, call: () => Promise<IntegrationStatus>, failed: string, after?: (s: IntegrationStatus) => void) {
    show(kind, null);
    try {
      const s = await call();
      setStatus(s);
      after?.(s);
      showNow(kind, s[kind] ? describe(kind, s) : { status: 'success', title: '연결을 끊었습니다' });
    } catch (e) {
      showNow(kind, { status: 'error', title: failed, description: e instanceof Error ? e.message : String(e) });
    }
  }

  const test = (kind: Kind) => run(kind, () => api.testIntegration(kind), '연결을 확인하지 못했습니다');
  const disconnect = (kind: Kind) => run(kind, () => api.saveIntegrations({ [kind]: null }), '연결을 끊지 못했습니다');

  const saveAtlassian = () =>
    run('atlassian', () => api.saveIntegrations({ atlassian: { site, email, token: atlToken } }), '연결하지 못했습니다', (s) => {
      setAtlToken('');
      setSite(s.atlassian?.site ?? site);
    });
  const saveNotion = () => run('notion', () => api.saveIntegrations({ notion: { token: notionToken } }), '연결하지 못했습니다', () => setNotionToken(''));

  const connectedButtons = (kind: Kind) =>
    status?.[kind] && (
      <>
        <Button label="연결 확인" variant="secondary" size="sm" clickAction={() => test(kind)} />
        <Button label="연결 끊기" variant="ghost" size="sm" clickAction={() => disconnect(kind)} />
      </>
    );
  const banner = (kind: Kind) => {
    const r = results[kind];
    return r && <Banner status={r.status} title={r.title} description={[r.description, r.at && `${r.at}에 확인했습니다.`].filter(Boolean).join(' ')} isDismissable onDismiss={() => show(kind, null)} />;
  };

  return (
    <VStack gap={5}>
      <VStack gap={2}>
        <div className="tool-tiles">
          {TOOLS.map((t) => (
            <ToolTile key={t.id} tool={t} status={status} />
          ))}
        </div>
        <Text type="supporting" color="secondary">
          가져오기·내보내기를 누를 때만 문서를 읽거나 씁니다. 내보내면 새 페이지나 티켓을 만들 뿐, 원래 있던 것을 고치거나 지우지 않습니다.
        </Text>
      </VStack>

      <VStack gap={2}>
        <SettingsCard title="Confluence · Jira (Atlassian 계정 하나로 함께 연결)">
          <GuideRow url={ATLASSIAN_TOKENS} button="토큰 페이지 열기">
            <li>토큰 페이지에서 ‘API 토큰 만들기(Create API token)’를 누릅니다. 옆의 ‘범위가 있는(with scopes)’ 토큰은 여기서 쓸 수 없습니다.</li>
            <li>이름과 만료일을 정합니다. 만료일은 최대 1년이고, 지나면 새로 만들어 넣어야 합니다.</li>
            <li>만든 토큰을 복사해 아래에 붙여넣고 ‘연결’을 누릅니다.</li>
          </GuideRow>
          <SettingsRow
            title="Atlassian 주소"
            icon={GlobeAltIcon}
            description="Jira나 Confluence를 열었을 때 주소창에 보이는 주소입니다."
            control={<TextInput label="Atlassian 주소" isLabelHidden size="sm" width={CONTROL_WIDTH} value={site} onChange={setSite} placeholder="https://팀이름.atlassian.net" />}
          />
          <SettingsRow
            title="계정 이메일"
            icon={AtSymbolIcon}
            control={<TextInput label="Atlassian 계정 이메일" isLabelHidden size="sm" width={CONTROL_WIDTH} type="email" value={email} onChange={setEmail} />}
          />
          <SettingsRow
            title="API 토큰"
            icon={KeyIcon}
            control={
              <TextInput label="Atlassian API 토큰" isLabelHidden size="sm" width={CONTROL_WIDTH} type="password" value={atlToken} onChange={setAtlToken} placeholder={status?.atlassian ? '바꿀 때만 입력' : ''} />
            }
          />
          <ActionRow>
            {(!status?.atlassian || atlToken.trim() || site !== status.atlassian.site || email !== status.atlassian.email) && (
              <Button
                label={status?.atlassian ? '저장' : '연결'}
                variant="primary"
                size="sm"
                isDisabled={!site.trim() || !email.trim() || (!atlToken.trim() && !status?.atlassian)}
                clickAction={saveAtlassian}
              />
            )}
            {connectedButtons('atlassian')}
          </ActionRow>
        </SettingsCard>
        {banner('atlassian')}
      </VStack>

      <VStack gap={2}>
        <SettingsCard title="Notion">
          <GuideRow url={NOTION_CONNECTIONS} button="연결 페이지 열기">
            <li>연결 페이지에서 ‘신규 연결(New connection)’을 누르고 이름을 적습니다. 워크스페이스를 확인하고 인증 방법은 ‘API 토큰’으로 둡니다. 콘텐츠 읽기와 입력(Insert content) 권한이 필요합니다.</li>
            <li>만든 연결의 토큰을 복사해 아래에 붙여넣고 ‘연결’을 누릅니다.</li>
            <li>
              <strong>Notion에서 쓸 페이지를 열고 오른쪽 위 ••• → 더 보기 → 연결 → 연결 추가하기(Add connections)에서 방금 만든 연결을 고릅니다.</strong> 이 단계를 빼먹으면 ‘페이지를 찾을 수 없습니다’ 오류가 납니다.
            </li>
          </GuideRow>
          <SettingsRow
            title="연결 토큰"
            icon={KeyIcon}
            control={
              <TextInput label="Notion 연결 토큰" isLabelHidden size="sm" width={CONTROL_WIDTH} type="password" value={notionToken} onChange={setNotionToken} placeholder={status?.notion ? '바꿀 때만 입력' : 'ntn_…'} />
            }
          />
          <ActionRow>
            {/* 연결된 뒤에는 새 토큰을 넣었을 때만 저장할 것이 있다 */}
            {(!status?.notion || notionToken.trim()) && <Button label={status?.notion ? '저장' : '연결'} variant="primary" size="sm" isDisabled={!notionToken.trim()} clickAction={saveNotion} />}
            {connectedButtons('notion')}
          </ActionRow>
        </SettingsCard>
        {banner('notion')}
      </VStack>
    </VStack>
  );
}
