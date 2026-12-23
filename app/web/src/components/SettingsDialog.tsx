// 설정 창: 왼쪽 메뉴와 검색으로 영역을 고르고, 오른쪽에 설정을 줄(row) 단위로 묶어 보여 준다.
// Astryx settings-dialog 템플릿 구조를 따른다. 메뉴, 좁은 화면의 탭, 검색이 모두 PANEL_GROUPS 한 목록을 읽는다.
// 이 앱은 StyleX 빌드를 쓰지 않아서, 템플릿의 xstyle 대신 styles.css의 settings-* 클래스로 배치한다.
import { Children, isValidElement, useEffect, useId, useMemo, useState, type ComponentType, type ReactNode, type SVGProps } from 'react';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Layout, LayoutContent, StackItem } from '@astryxdesign/core/Layout';
import { HStack } from '@astryxdesign/core/HStack';
import { VStack } from '@astryxdesign/core/VStack';
import { SideNav, SideNavItem, SideNavSection } from '@astryxdesign/core/SideNav';
import { ListItem } from '@astryxdesign/core/List';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { TextArea } from '@astryxdesign/core/TextArea';
import { Switch } from '@astryxdesign/core/Switch';
import { Token } from '@astryxdesign/core/Token';
import { Kbd } from '@astryxdesign/core/Kbd';
import { MoreMenu } from '@astryxdesign/core/MoreMenu';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Selector } from '@astryxdesign/core/Selector';
import { Banner } from '@astryxdesign/core/Banner';
import { useMediaQuery } from '@astryxdesign/core/hooks';
import {
  ArrowDownTrayIcon,
  ArrowPathIcon,
  AtSymbolIcon,
  BellIcon,
  ChartBarIcon,
  ChevronRightIcon,
  CommandLineIcon,
  ComputerDesktopIcon,
  CpuChipIcon,
  DocumentDuplicateIcon,
  DocumentTextIcon,
  FolderIcon,
  GlobeAltIcon,
  KeyIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  PuzzlePieceIcon,
  SparklesIcon,
  UserGroupIcon,
  UserIcon,
} from '@heroicons/react/24/outline';
import { api, chooseFolder, type Agent, type AgentView, type IntegrationStatus, type Persona, type Role, type Seat, type Template, type Usage } from '../api';
import { useApp, usableAgents } from '../state';
import { usePref } from '../prefs';
import { AgentIcon } from './AgentIcon';
import { AgentModelPicker } from './SeatPicker';
import type { PanelId } from '../settings';
import { LoginDialog } from './LoginDialog';
import { CliUpdateSettings } from './CliUpdates';
import { useUpdateCheck } from './Update';


type IconComponent = ComponentType<SVGProps<SVGSVGElement>>;

interface PanelConfig {
  id: PanelId;
  label: string;
  description: string;
  icon: IconComponent;
}

// 메뉴(넓은 화면), 탭(좁은 화면), 검색 결과가 모두 이 목록을 읽는다
const PANEL_GROUPS: { label: string; panels: PanelConfig[] }[] = [
  {
    label: 'AI',
    panels: [
      { id: 'agents', label: 'AI 에이전트', description: '이 PC에 설치되어 토론과 리뷰에 쓸 수 있는 AI입니다.', icon: CpuChipIcon },
      { id: 'install', label: 'AI 설치', description: '아직 이 PC에 없는 AI를 설치합니다.', icon: ArrowDownTrayIcon },
      { id: 'usage', label: '사용량', description: '최근 7일 동안 이 PC에서 Grusoop이 AI를 부른 기록입니다. 실제 남은 한도는 각 서비스의 계정 화면에서 확인하세요.', icon: ChartBarIcon },
      { id: 'chat', label: '작업실', description: '에이전트를 여는 기본 방식과, Claude·Codex가 문서를 만드는 작업 폴더의 위치입니다.', icon: CommandLineIcon },
    ],
  },
  {
    label: '토론·리뷰',
    panels: [
      { id: 'personas', label: '관점', description: '토론 참가자와 리뷰어가 무엇을 중심으로 판단하는지입니다. 같은 AI도 관점이 다르면 다른 의견을 냅니다.', icon: UserGroupIcon },
      { id: 'roles', label: '페르소나', description: '토론 참가자와 리뷰어가 어떤 역할과 성향으로 판단하는지입니다. 관점과 함께 고를 수 있습니다.', icon: UserIcon },
      { id: 'templates', label: '리뷰 요청 템플릿', description: '자주 쓰는 리뷰 요청과 리뷰어 관점입니다. 새 템플릿은 새 문서 리뷰 화면에서 요청을 쓰고 저장합니다.', icon: DocumentDuplicateIcon },
    ],
  },
  {
    label: '연결',
    panels: [
      { id: 'integrations', label: '업무 도구 연동', description: 'Confluence·Jira·Notion에서 문서를 가져오고 결과를 내보냅니다. 토큰은 이 PC에만 저장됩니다.', icon: PuzzlePieceIcon },
    ],
  },
  {
    label: '앱',
    panels: [{ id: 'app', label: '알림·업데이트', description: '알림을 받는 방식, 앱 업데이트, 단축키, 기록이 저장되는 곳입니다.', icon: BellIcon }],
  },
];

const PANELS = PANEL_GROUPS.flatMap((g) => g.panels);

function panelConfig(id: PanelId) {
  return PANELS.find((p) => p.id === id) ?? PANELS[0];
}

// 검색 목록: 화면에 적힌 이름보다 사람들이 실제로 찾는 말로 찾을 수 있게 따로 둔다
const SEARCHABLE: { title: string; description: string; panel: PanelId; icon: IconComponent; keywords?: string }[] = [
  { title: '연결 테스트', description: 'AI가 답하는지 확인합니다', panel: 'agents', icon: CpuChipIcon, keywords: 'claude codex antigravity opencode 로그인 상태' },
  { title: 'AI 로그인', description: 'Claude·Codex·Antigravity·OpenCode에 앱에서 로그인', panel: 'agents', icon: KeyIcon, keywords: 'login 계정 바꾸기 구독 다시 로그인' },
  { title: 'AI 다시 찾기', description: '새로 설치한 AI를 찾습니다', panel: 'agents', icon: ArrowPathIcon },
  { title: 'CLI 업데이트', description: 'Claude Code·Codex·OpenCode를 최신 버전으로', panel: 'agents', icon: ArrowPathIcon, keywords: '자동 업데이트 알림 버전 모델 최신 update cli' },
  { title: '메인 AI', description: '새 토론·리뷰·채팅에 먼저 정해지는 AI와 모델', panel: 'agents', icon: SparklesIcon, keywords: '기본 AI 대표' },
  { title: '시작 안내 다시 보기', description: '처음 실행할 때 보는 AI 준비 안내', panel: 'agents', icon: SparklesIcon, keywords: '온보딩 onboarding 처음' },
  { title: 'AI 설치', description: 'Claude, Codex, OpenCode는 앱에서 바로 설치합니다', panel: 'install', icon: ArrowDownTrayIcon, keywords: 'npm 무료 모델' },
  { title: '사용량', description: 'AI별 호출 수, 실패, 평균 응답 시간', panel: 'usage', icon: ChartBarIcon, keywords: '한도 limit 구독' },
  { title: '작업 폴더 위치', description: '작업실 문서를 만들 폴더', panel: 'chat', icon: FolderIcon, keywords: '파일 생성 위치 경로 저장 workspace' },
  { title: '터미널 자동 종료', description: '오래 안 쓴 앱 안 터미널을 끝내 메모리 아끼기', panel: 'chat', icon: CommandLineIcon, keywords: '메모리 idle 시간 끄기' },
  { title: '에이전트 열기 방식', description: '채팅으로 열지, 각 AI의 CLI 터미널로 열지', panel: 'chat', icon: CommandLineIcon, keywords: '터미널 terminal cli 채팅 기본 방식 에이전트별' },
  { title: '관점 추가', description: '참가자·리뷰어에게 줄 새 관점', panel: 'personas', icon: UserGroupIcon, keywords: 'perspective' },
  { title: '페르소나 추가', description: 'CEO, PM, 보안 전문가처럼 역할과 성향', panel: 'roles', icon: UserIcon, keywords: '페르소나 persona 역할 직무' },
  { title: '리뷰 요청 템플릿', description: '저장한 템플릿 지우기', panel: 'templates', icon: DocumentDuplicateIcon },
  { title: 'Confluence · Jira', description: 'Atlassian 주소, 이메일, API 토큰', panel: 'integrations', icon: PuzzlePieceIcon, keywords: 'atlassian 토큰 티켓' },
  { title: 'Notion', description: '내부 통합 토큰', panel: 'integrations', icon: PuzzlePieceIcon },
  { title: '데스크톱 알림', description: '토론이 끝나거나 의견을 고를 차례에 알림', panel: 'app', icon: BellIcon, keywords: 'dock 배지' },
  { title: '단축키', description: '빠른 이동 ⌘K, 설정 열기 ⌘,', panel: 'app', icon: CommandLineIcon },
  { title: '업데이트 확인', description: '지금 버전과 새 버전 확인', panel: 'app', icon: ArrowPathIcon, keywords: '버전 version update 최신' },
  { title: '기록 저장 위치', description: '~/.ai-council', panel: 'app', icon: FolderIcon, keywords: '데이터 폴더' },
];

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/* ------------------------------------------------------------------ *
 * 설정 줄(row)과 묶음(card)
 * ------------------------------------------------------------------ */

// 한 주제의 설정 줄을 회색 카드 하나에 묶는다. 카드에는 제목만 있고 설명은 없다.
export function SettingsCard({ title, children }: { title?: string; children: ReactNode }) {
  const rows = Children.toArray(children).filter(Boolean);
  return (
    <VStack gap={1.5}>
      {title != null && (
        <Text type="supporting" weight="semibold" color="secondary">
          {title}
        </Text>
      )}
      <Card padding={0} width="100%" variant="muted">
        <ul className="settings-list">
          {rows.map((r, i) => (
            <li key={i}>
              {i > 0 && <Divider variant="subtle" />}
              {r}
            </li>
          ))}
        </ul>
      </Card>
    </VStack>
  );
}

// 설정 하나: 왼쪽에 아이콘·이름·설명, 오른쪽에 조작. 패널 폭이 480px보다 좁으면 모든 줄이 함께 세로로 쌓인다.
export function SettingsRow({
  title,
  titleAccessory,
  description,
  icon,
  control,
  detail,
}: {
  title: string;
  titleAccessory?: ReactNode;
  description?: ReactNode;
  icon: IconComponent | ReactNode;
  control?: ReactNode;
  detail?: ReactNode;
}) {
  // AI 로고처럼 이미 그린 아이콘은 그대로, heroicons 컴포넌트는 Icon으로 그린다
  const glyph = isValidElement(icon) ? icon : <Icon icon={icon as IconComponent} size="sm" color="secondary" />;
  return (
    <div className="settings-row">
      <div className="settings-line">
        <div className="settings-name">
          <span className="settings-icon">{glyph}</span>
          <div className="settings-text">
            {titleAccessory == null ? (
              <Text type="label">{title}</Text>
            ) : (
              <HStack gap={1.5} align="center" wrap="wrap">
                <Text type="label">{title}</Text>
                {titleAccessory}
              </HStack>
            )}
            {description != null && (
              <Text type="supporting" color="secondary">
                {description}
              </Text>
            )}
          </div>
        </div>
        {control != null && <div className="settings-control">{control}</div>}
      </div>
      {detail}
    </div>
  );
}

// 카드 맨 아래, 묶음 전체에 걸리는 버튼 줄 (다시 찾기, 추가하기 등)
export function ActionRow({ children }: { children: ReactNode }) {
  return (
    <div className="settings-row">
      <HStack gap={2} wrap="wrap">
        {children}
      </HStack>
    </div>
  );
}

const CONTROL_WIDTH = 240;

/* ------------------------------------------------------------------ *
 * 패널 내용
 * ------------------------------------------------------------------ */

const STATUS: Record<Agent['status'], { label: string; color: 'green' | 'gray' | 'orange' | 'red' }> = {
  ready: { label: '사용 가능', color: 'green' },
  untested: { label: '연결 테스트 전', color: 'gray' },
  login: { label: '로그인 필요', color: 'orange' },
  error: { label: '연결 오류', color: 'red' },
  blocked: { label: '허용 필요', color: 'orange' },
  'not-installed': { label: '설치 안 됨', color: 'gray' },
};

export function AgentRow({ agent }: { agent: Agent }) {
  const { refreshAgents } = useApp();
  const [busy, setBusy] = useState(false);
  const [login, setLogin] = useState(false); // 로그인 창을 열었는지
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const s = STATUS[agent.status];

  async function test() {
    setBusy(true);
    setMessage(null);
    try {
      const r = await api.testAgent(agent.id, '');
      setMessage(r.ok ? { ok: true, text: '정상적으로 응답했습니다.' } : { ok: false, text: r.error ?? '응답이 없습니다.' });
      refreshAgents().catch(() => {});
    } catch (e) {
      setMessage({ ok: false, text: (e instanceof Error ? e.message : String(e)) });
    } finally {
      setBusy(false);
    }
  }

  async function allow(on: boolean) {
    try {
      await api.allowAgent(agent.id, on);
      await refreshAgents();
    } catch (e) {
      setMessage({ ok: false, text: (e instanceof Error ? e.message : String(e)) });
    }
  }

  const unsafe = agent.readonly === 'none';
  const lines = [
    agent.account,
    agent.note,
    !agent.images ? '첨부 이미지는 보지 못하고 글만 봅니다.' : null,
    unsafe ? '이 AI는 파일 수정·명령 실행을 막는 옵션이 공식 문서에 없습니다. 빈 임시 폴더에서 실행하지만 PC의 다른 파일에 접근할 수 있으니, 믿을 수 있을 때만 허용하세요.' : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <SettingsRow
      title={agent.name}
      titleAccessory={
        <HStack gap={1} align="center">
          <Token label={s.label} size="sm" color={s.color} />
          {agent.experimental && <Token label="실험적" size="sm" color="purple" />}
        </HStack>
      }
      icon={<AgentIcon id={agent.id} name={agent.name} size={20} dim={!agent.runnable} />}
      description={
        <>
          {lines}
          {message ? (
            <span style={{ display: 'block', color: message.ok ? 'var(--color-text-success, #1F7A45)' : 'var(--color-text-danger, #B42318)' }}>{message.text}</span>
          ) : (
            agent.status === 'error' && agent.lastError && <span style={{ display: 'block', color: 'var(--color-text-danger, #B42318)' }}>{agent.lastError}</span>
          )}
        </>
      }
      control={
        (agent.status === 'login' || agent.runnable || unsafe) && (
          <HStack gap={2} align="center">
            {unsafe && <Switch label={`${agent.name} 사용 허용`} isLabelHidden value={agent.allowed} onChange={allow} />}
            {agent.loginable && <Button label={['ready', 'error'].includes(agent.status) ? '다시 로그인' : '로그인'} variant={agent.status === 'login' ? 'primary' : 'ghost'} size="sm" onClick={() => setLogin(true)} />}
            {login && (
              <LoginDialog
                agent={agent}
                onClose={() => {
                  setLogin(false);
                  setMessage(null);
                }}
              />
            )}
            {agent.runnable && <Button label="연결 테스트" variant="secondary" size="sm" clickAction={test} isLoading={busy} />}
          </HStack>
        )
      }
    />
  );
}

// 메인 AI: 새 토론·리뷰·채팅에서 먼저 정해지는 AI와 모델
// 아직 고르지 않았으면 목록의 첫 AI를 보여 주되 저장하지는 않는다. 고르는 칸이 모델 목록을 받으며
// 첫 모델을 스스로 채우는 것(모델이 빈 채로 같은 AI)은 사용자가 고른 것이 아니므로 저장하지 않는다.
export function MainAgentPicker({ onPicked }: { onPicked?: (mainAgent: { agentId: string; model: string }) => void } = {}) {
  const { agents, settings, saveSettings } = useApp();
  const usable = usableAgents(agents);
  const main = settings?.mainAgent;
  const chosen = usable.find((a) => a.id === main?.agentId);
  const current = chosen ?? usable[0];
  const [seat, setSeat] = useState<Seat | null>(null); // 칸에 보이는 값 (자동으로 채운 모델 포함)
  const [touched, setTouched] = useState(false); // 사용자가 직접 골랐는지
  if (!current) return <Text color="secondary">토론·리뷰에 쓸 수 있는 AI가 아직 없습니다.</Text>;
  const shown = seat ?? { agentId: current.id, model: chosen ? main!.model : '', label: current.name, persona: null };
  return (
    <VStack gap={1.5}>
      <AgentModelPicker
        seat={shown}
        labelPrefix="메인"
        withPersona={false}
        onChange={(s) => {
          const autoFill = !touched && !chosen && s.agentId === shown.agentId && !shown.model;
          setSeat(s);
          if (autoFill) return;
          setTouched(true);
          const picked = { agentId: s.agentId, model: s.model };
          if (onPicked) onPicked(picked);
          else if (s.agentId !== main?.agentId || s.model !== main?.model) saveSettings({ mainAgent: picked });
        }}
      />
      {!chosen && !touched && (
        <Text type="supporting" color="secondary">
          아직 고르지 않았습니다. 고르기 전에는 목록의 첫 AI({current.name})가 먼저 정해집니다.
        </Text>
      )}
    </VStack>
  );
}

function AgentsPanel() {
  const { agents, refreshAgents, saveSettings, go } = useApp();
  const installed = (agents ?? []).filter((a) => a.installed);
  if (!agents) {
    return (
      <HStack gap={2} align="center">
        <Spinner size="sm" />
        <Text color="secondary">이 PC에서 AI를 찾는 중…</Text>
      </HStack>
    );
  }
  return (
    <VStack gap={5}>
      <SettingsCard title="메인 AI">
        <SettingsRow title="새 토론·리뷰·채팅에 먼저 정해지는 AI" icon={SparklesIcon} description="사회자, 첫 참가자와 리뷰어, 새 채팅의 AI로 먼저 정해집니다. 화면마다 바꿀 수 있습니다." />
        <div className="settings-row">
          <MainAgentPicker />
        </div>
      </SettingsCard>
      <SettingsCard title={`설치됨 · ${installed.length}개`}>
        {installed.map((a) => (
          <AgentRow key={a.id} agent={a} />
        ))}
        {!installed.length && <SettingsRow title="찾은 AI가 없습니다" icon={CpuChipIcon} description="AI 설치에서 하나 이상 설치하세요." />}
        <ActionRow>
          <Button label="다시 찾기" variant="ghost" size="sm" icon={<Icon icon={ArrowPathIcon} size="sm" />} clickAction={refreshAgents} />
          <Button
            label="시작 안내 다시 보기"
            variant="ghost"
            size="sm"
            clickAction={async () => {
              await saveSettings({ onboarded: false });
              go('');
            }}
          />
        </ActionRow>
      </SettingsCard>
      <CliUpdateSettings />
    </VStack>
  );
}

export function InstallRow({ agent }: { agent: Agent }) {
  const { refreshAgents } = useApp();
  const [state, setState] = useState<'idle' | 'installing' | 'error'>('idle');
  const [error, setError] = useState('');

  async function install() {
    setState('installing');
    try {
      const r = await api.install(agent.id);
      if (r.manual) {
        if (r.homepage) window.open(r.homepage, '_blank', 'noopener');
        setState('idle');
        return;
      }
      if (r.ok) {
        await refreshAgents();
        setState('idle');
      } else {
        setError(r.error ?? '설치하지 못했습니다.');
        setState('error');
      }
    } catch (e) {
      setError((e instanceof Error ? e.message : String(e)));
      setState('error');
    }
  }

  return (
    <SettingsRow
      title={agent.name}
      icon={<AgentIcon id={agent.id} name={agent.name} size={20} />}
      description={
        <>
          <span className="mono">{agent.cmd}</span>
          {agent.id === 'opencode' && ' · 계정 없이 무료 모델로 토론에 참여할 수 있습니다'}
          {agent.experimental && ' · 실험적 지원'}
          {state === 'error' && <span style={{ display: 'block', color: 'var(--color-text-danger, #B42318)' }}>{error}</span>}
        </>
      }
      control={
        <Button
          label={agent.installable ? (state === 'installing' ? '설치 중' : '설치') : '설치 안내'}
          variant="secondary"
          size="sm"
          clickAction={install}
          isLoading={state === 'installing'}
          tooltip={agent.installable ? '앱이 자동으로 설치합니다' : '공식 설치 안내 페이지를 엽니다'}
        />
      }
    />
  );
}

function InstallPanel() {
  const { agents } = useApp();
  const [query, setQuery] = useState('');
  const match = (a: Agent) => !query || `${a.name} ${a.cmd}`.toLowerCase().includes(query.toLowerCase());
  const missing = (agents ?? []).filter((a) => !a.installed && match(a));
  return (
    <VStack gap={5}>
      <TextInput label="AI 검색" isLabelHidden type="search" value={query} onChange={setQuery} placeholder="AI 이름으로 찾기" size="sm" width="100%" startIcon={MagnifyingGlassIcon} />
      {missing.length > 0 && (
        <SettingsCard title="토론·리뷰에 쓸 수 있는 AI">
          {missing.map((a) => (
            <InstallRow key={a.id} agent={a} />
          ))}
        </SettingsCard>
      )}
      {!missing.length && <Text color="secondary">{query ? `'${query}'에 맞는 AI가 없습니다.` : '설치할 수 있는 AI를 모두 설치했습니다.'}</Text>}
    </VStack>
  );
}

// 에이전트 열기 방식 카드의 작은 미리보기 (실제 화면을 줄여 그린 것)
function ViewPreview({ view }: { view: AgentView }) {
  if (view === 'chat') {
    return (
      <div className="view-preview chat" aria-hidden="true">
        <div className="vp-bubble me">기획서 초안 만들어 줘</div>
        <div className="vp-line" style={{ width: '88%' }} />
        <div className="vp-line" style={{ width: '70%' }} />
        <div className="vp-file">기획서.md</div>
        <div className="vp-input">메시지를 입력하세요</div>
      </div>
    );
  }
  return (
    <div className="view-preview term" aria-hidden="true">
      <div className="vp-term-title">Claude Code</div>
      <div className="vp-term-dim">Opus · ~/Grusoop/작업</div>
      <div>&gt; 기획서 초안 만들어 줘</div>
      <div>
        <span className="vp-term-dot">●</span> Write(기획서.md)
      </div>
      <div className="vp-term-dim">&nbsp; ⎿ Wrote 42 lines</div>
      <div className="vp-term-prompt">❯ ▍</div>
    </div>
  );
}

const VIEW_CHOICES: { view: AgentView; label: string; description: string }[] = [
  { view: 'chat', label: '채팅', description: '말풍선 대화, 실시간 출력과 실행 기록, 기록·알림' },
  { view: 'terminal', label: '터미널', description: '각 에이전트의 CLI 화면을 앱 안에서 그대로' },
];

function AgentViewSetting() {
  const { agents, settings, saveSettings } = useApp();
  const usable = usableAgents(agents);
  const base = settings?.agentView ?? 'chat';
  const perAgent = settings?.agentViews ?? {};
  const [open, setOpen] = useState(Object.keys(perAgent).length > 0);
  const baseLabel = base === 'chat' ? '채팅' : '터미널';

  function setAgent(agentId: string, value: string) {
    const next = { ...perAgent };
    if (value === 'default') delete next[agentId];
    else next[agentId] = value as AgentView;
    saveSettings({ agentViews: next });
  }

  return (
    <VStack gap={1.5}>
      <Text type="supporting" weight="semibold" color="secondary">
        에이전트 열기 방식
      </Text>
      <Text type="supporting" color="secondary">
        작업실에서 에이전트를 여는 기본 방식입니다. 열린 채팅에서도 오른쪽 위 토글로 언제든 바꿀 수 있습니다.
      </Text>
      <div className="view-choices" role="radiogroup" aria-label="에이전트 열기 기본 방식">
        {VIEW_CHOICES.map((c) => (
          <button
            key={c.view}
            type="button"
            role="radio"
            aria-checked={base === c.view}
            className="view-choice"
            onClick={() => saveSettings({ agentView: c.view })}
          >
            <ViewPreview view={c.view} />
            <span className="view-choice-label">
              <span className="view-choice-mark" aria-hidden="true" />
              <span>
                <strong>{c.label}</strong>
                <span className="view-choice-desc">{c.description}</span>
              </span>
            </span>
          </button>
        ))}
      </div>
      <div>
        <Button label={open ? '에이전트별로 선택 접기' : '에이전트별로 선택'} variant="ghost" size="sm" icon={<Icon icon={ChevronRightIcon} size="sm" />} onClick={() => setOpen(!open)} />
      </div>
      {open && (
        <SettingsCard>
          {usable.map((a) => (
            <SettingsRow
              key={a.id}
              title={a.name}
              icon={<AgentIcon id={a.id} name={a.name} size={20} />}
              description={perAgent[a.id] ? undefined : `기본 방식(${baseLabel})을 따릅니다`}
              control={
                <Selector
                  label={`${a.name} 열기 방식`}
                  isLabelHidden
                  width={180}
                  value={perAgent[a.id] ?? 'default'}
                  onChange={(v) => setAgent(a.id, v)}
                  options={[
                    { value: 'default', label: `기본 (${baseLabel})` },
                    { value: 'chat', label: '채팅' },
                    { value: 'terminal', label: '터미널' },
                  ]}
                />
              }
            />
          ))}
          {!usable.length && <SettingsRow title="쓸 수 있는 AI가 없습니다" icon={CpuChipIcon} description="AI 에이전트에서 먼저 연결하세요." />}
        </SettingsCard>
      )}
    </VStack>
  );
}

function ChatPanel() {
  const { settings, saveSettings } = useApp();
  const [error, setError] = useState<string | null>(null);
  const custom = settings?.workspaceRoot ?? null;
  const root = custom ?? settings?.workspaceDefault ?? '';

  async function change() {
    setError(null);
    try {
      const folder = await chooseFolder('작업실 작업 폴더를 만들 위치를 고르세요');
      if (folder) await saveSettings({ workspaceRoot: folder });
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <VStack gap={6}>
      <AgentViewSetting />
      <SettingsCard title="작업 폴더">
        <SettingsRow
          title="새 채팅의 작업 폴더를 만들 위치"
          icon={FolderIcon}
          description={
            <>
              <span className="mono" style={{ overflowWrap: 'anywhere' }}>
                {root}
              </span>
              {!custom && ' (기본 위치)'}
              <span style={{ display: 'block' }}>작업실은 이 폴더 아래에 채팅마다 폴더를 만듭니다. 이미 만든 채팅의 폴더는 옮기지 않습니다.</span>
            </>
          }
          control={
            <HStack gap={2} align="center">
              <Button label="위치 바꾸기" variant="secondary" size="sm" clickAction={change} />
              {custom && <Button label="기본 위치로" variant="ghost" size="sm" clickAction={() => saveSettings({ workspaceRoot: null })} />}
            </HStack>
          }
        />
      </SettingsCard>
      {error && <Banner status="error" title={error} />}
      <SettingsCard title="터미널">
        <SettingsRow
          title="오래 안 쓴 터미널 자동 종료"
          icon={CommandLineIcon}
          description="앱 안 터미널에서 키 입력도 출력도 없이 이 시간이 지나면 CLI를 끝내 메모리를 돌려받습니다. CLI가 일하며 출력하는 동안은 끝내지 않고, 다시 열면 같은 세션을 이어 갑니다."
          control={
            <Selector
              label="터미널 자동 종료 시간"
              isLabelHidden
              width={160}
              value={String(settings?.terminalIdleMinutes ?? 30)}
              onChange={(v) => saveSettings({ terminalIdleMinutes: Number(v) })}
              options={[
                { value: '10', label: '10분' },
                { value: '30', label: '30분' },
                { value: '60', label: '1시간' },
                { value: '120', label: '2시간' },
                { value: '0', label: '끄지 않음' },
              ]}
            />
          }
        />
      </SettingsCard>
    </VStack>
  );
}

const compact = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}k` : String(Math.round(n)));

function UsagePanel() {
  const { agents } = useApp();
  const [usage, setUsage] = useState<Usage[] | null>(null);
  const [range, setRange] = useState<'week' | 'month'>('week');
  useEffect(() => {
    api.usage().then(setUsage).catch(() => setUsage([]));
  }, []);
  const name = (id: string) => agents?.find((a) => a.id === id)?.name ?? id;
  const rows = (usage ?? []).filter((u) => u.week > 0 || u.lastLimit || (u.tokensMonth?.calls ?? 0) > 0).sort((a, b) => b.week - a.week);
  if (!usage) return <Spinner size="sm" />;
  return (
    <VStack gap={5}>
      <HStack gap={2} align="center">
        <SegmentedControl label="기간" value={range} onChange={(v) => setRange(v as 'week' | 'month')} size="sm">
          <SegmentedControlItem value="week" label="최근 7일" />
          <SegmentedControlItem value="month" label="최근 30일" />
        </SegmentedControl>
        <Text type="supporting" color="secondary">
          그루숲에서 부른 것만 셉니다. 터미널에서 직접 쓴 사용량은 빠집니다.
        </Text>
      </HStack>
      {rows.length ? (
        rows.map((u) => {
          const t = range === 'week' ? u.tokensWeek : u.tokensMonth;
          const tiles = t?.counted
            ? [
                ['입력 토큰', compact(t.input)],
                ['출력 토큰', compact(t.output)],
                ['캐시 읽기', compact(t.cacheRead)],
                ['캐시 쓰기', compact(t.cacheWrite)],
                ['캐시 재사용률', t.input + t.cacheRead ? `${Math.round((t.cacheRead / (t.input + t.cacheRead)) * 100)}%` : '-'],
                ...(t.cost ? [['예상 API 비용', `$${t.cost.toFixed(2)}`]] : []),
              ]
            : [];
          return (
            <SettingsCard key={u.agentId} title={name(u.agentId)}>
              <SettingsRow
                title={`호출 ${range === 'week' ? u.week : (t?.calls ?? u.week)}회`}
                icon={<AgentIcon id={u.agentId} name={name(u.agentId)} size={20} />}
                titleAccessory={u.lastLimit ? <Token label="한도 오류 있음" size="sm" color="orange" /> : undefined}
                description={
                  <>
                    오늘 {u.today}회 · 최근 7일 실패 {u.failures}회{u.avgSeconds != null ? ` · 평균 응답 ${u.avgSeconds}초` : ''}
                    {u.lastLimit && (
                      <span style={{ display: 'block' }}>
                        마지막 한도 오류 {new Date(u.lastLimit.at).toLocaleString('ko-KR')} · {u.lastLimit.message}
                      </span>
                    )}
                  </>
                }
              />
              {tiles.length > 0 ? (
                <div className="usage-tiles">
                  {tiles.map(([label, value]) => (
                    <div key={label} className="usage-tile">
                      <strong>{value}</strong>
                      <span>{label}</span>
                    </div>
                  ))}
                </div>
              ) : (
                <SettingsRow title="토큰 정보 없음" icon={ChartBarIcon} description="이 AI는 답할 때 토큰 수를 알려 주지 않거나, 아직 토큰을 기록한 호출이 없습니다. (토큰은 0.4.1부터 기록합니다)" />
              )}
              {t?.cost ? (
                <Text type="supporting" color="secondary">
                  예상 비용은 Claude가 알려 준 API 요금 기준입니다. 구독 요금제를 쓰면 실제로 청구되는 금액과 다릅니다.
                </Text>
              ) : null}
            </SettingsCard>
          );
        })
      ) : (
        <SettingsCard title="AI별 사용량">
          <SettingsRow title="아직 기록이 없습니다" icon={ChartBarIcon} description="토론이나 리뷰를 하면 AI별로 쌓입니다." />
        </SettingsCard>
      )}
    </VStack>
  );
}

function PersonasPanel() {
  const { personas, setPersonas } = useApp();
  const [draft, setDraft] = useState<Persona | null>(null);

  async function save() {
    if (!draft?.name.trim()) return;
    const exists = personas.some((p) => p.id === draft.id);
    await setPersonas(exists ? personas.map((p) => (p.id === draft.id ? draft : p)) : [...personas, draft]);
    setDraft(null);
  }

  const editor = draft && (
    <VStack gap={3}>
      <TextInput label="관점 이름" value={draft.name} onChange={(name) => setDraft({ ...draft, name })} placeholder="예: 보안 담당자 관점" width="100%" hasAutoFocus />
      <TextArea label="설명" value={draft.description} onChange={(description) => setDraft({ ...draft, description })} rows={2} placeholder="이 관점에서 무엇을 중심으로 판단하는지" />
      <HStack gap={2}>
        <Button label="저장" variant="primary" size="sm" clickAction={save} isDisabled={!draft.name.trim()} />
        <Button label="취소" variant="secondary" size="sm" onClick={() => setDraft(null)} />
      </HStack>
    </VStack>
  );
  const isNew = draft && !personas.some((p) => p.id === draft.id);

  return (
    <VStack gap={5}>
      <SettingsCard title="내 관점">
        {personas.map((p) => {
          return (
            <SettingsRow
              key={p.id}
              title={p.name}
              icon={UserIcon}
              description={p.description}
              control={
                <MoreMenu
                  label={`${p.name} 메뉴`}
                  size="sm"
                  items={[
                    { label: '수정', onClick: () => setDraft(p) },
                    { label: '삭제', variant: 'destructive' as const, onClick: () => setPersonas(personas.filter((x) => x.id !== p.id)) },
                  ]}
                />
              }
              detail={draft?.id === p.id ? editor : undefined}
            />
          );
        })}
        {isNew ? (
          <SettingsRow title="새 관점" icon={PlusIcon} detail={editor} />
        ) : (
          <ActionRow>
            <Button label="관점 추가" variant="ghost" size="sm" icon={<Icon icon={PlusIcon} size="sm" />} onClick={() => setDraft({ id: `p${Date.now()}`, name: '', description: '' })} />
          </ActionRow>
        )}
      </SettingsCard>

    </VStack>
  );
}

function RolesPanel() {
  const { roles, setRoles } = useApp();
  const [draft, setDraft] = useState<Role | null>(null);

  async function save() {
    if (!draft?.name.trim()) return;
    const exists = roles.some((r) => r.id === draft.id);
    await setRoles(exists ? roles.map((r) => (r.id === draft.id ? draft : r)) : [...roles, draft]);
    setDraft(null);
  }
  const field = (key: keyof Role, label: string, placeholder: string) => (
    <TextInput label={label} isOptional={key !== 'name'} value={draft?.[key] ?? ''} onChange={(v) => draft && setDraft({ ...draft, [key]: v })} placeholder={placeholder} width="100%" />
  );
  const editor = draft && (
    <VStack gap={3}>
      {field('name', '이름', '예: 시니어 프로덕트 매니저')}
      {field('title', '직무·역할', '예: PM')}
      {field('career', '경력', '예: 15년')}
      {field('expertise', '전문 분야', '예: B2B SaaS, 결제')}
      {field('tendency', '판단 성향', '예: 데이터로 말하고, 범위를 좁히는 쪽을 택한다')}
      <TextArea label="상세 행동 지침" isOptional value={draft.guide} onChange={(guide) => setDraft({ ...draft, guide })} rows={3} placeholder="예: 모든 제안에 성공 지표를 붙이고, 출시 후 측정 방법을 물어본다" />
      <HStack gap={2}>
        <Button label="저장" variant="primary" size="sm" clickAction={save} isDisabled={!draft.name.trim()} />
        <Button label="취소" variant="secondary" size="sm" onClick={() => setDraft(null)} />
      </HStack>
    </VStack>
  );
  const isNew = draft && !roles.some((r) => r.id === draft.id);

  return (
    <VStack gap={5}>
      <SettingsCard title="내 페르소나">
        {roles.map((r) => (
          <SettingsRow
            key={r.id}
            title={r.name}
            icon={UserIcon}
            description={[r.title, r.career && `경력 ${r.career}`, r.tendency].filter(Boolean).join(' · ')}
            control={
              <MoreMenu
                label={`${r.name} 메뉴`}
                size="sm"
                items={[
                  { label: '수정', onClick: () => setDraft(r) },
                  { label: '삭제', variant: 'destructive' as const, onClick: () => setRoles(roles.filter((x) => x.id !== r.id)) },
                ]}
              />
            }
            detail={draft?.id === r.id ? editor : undefined}
          />
        ))}
        {isNew ? (
          <SettingsRow title="새 페르소나" icon={PlusIcon} detail={editor} />
        ) : (
          <ActionRow>
            <Button
              label="페르소나 추가"
              variant="ghost"
              size="sm"
              icon={<Icon icon={PlusIcon} size="sm" />}
              onClick={() => setDraft({ id: `r${Date.now()}`, name: '', title: '', career: '', expertise: '', tendency: '', guide: '' })}
            />
          </ActionRow>
        )}
      </SettingsCard>
      <Text type="supporting" color="secondary">
        페르소나는 AI의 판단 방식과 답하는 태도를 정하는 설정입니다. 실제 경력이나 자격, 실제 사용자 조사 결과를 뜻하지 않습니다.
      </Text>
    </VStack>
  );
}

function TemplatesPanel() {
  const { personas } = useApp();
  const [templates, setTemplates] = useState<Template[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.templates().then(setTemplates).catch(() => setTemplates([]));
  }, []);

  async function save(list: Template[]) {
    setTemplates(list);
    await api.saveTemplates(list).catch((e) => setError(errorText(e)));
  }

  const personaNames = (t: Template) =>
    (t.personaIds ?? [])
      .map((id) => personas.find((p) => p.id === id)?.name)
      .filter(Boolean)
      .join(', ');

  if (!templates) return <Spinner size="sm" />;
  return (
    <VStack gap={5}>
      <SettingsCard title="내 템플릿">
        {templates.length ? (
          templates.map((t) => {
            const names = personaNames(t);
            return (
              <SettingsRow
                key={t.id}
                title={t.name}
                icon={DocumentTextIcon}
                description={`${t.request}${names ? ` · 리뷰어 관점: ${names}` : ''}`}
                control={
                  <MoreMenu
                    label={`${t.name} 메뉴`}
                    size="sm"
                    items={[
                      { label: '삭제', variant: 'destructive' as const, onClick: () => save(templates.filter((x) => x.id !== t.id)) },
                    ]}
                  />
                }
              />
            );
          })
        ) : (
          <SettingsRow title="저장한 템플릿이 없습니다" icon={DocumentTextIcon} description="새 문서 리뷰 화면에서 요청을 쓰고 '템플릿으로 저장'을 누르세요." />
        )}
      </SettingsCard>

      {error && <Banner status="error" title="저장하지 못했습니다" description={error} />}
    </VStack>
  );
}

function IntegrationsPanel() {
  const [status, setStatus] = useState<IntegrationStatus | null>(null);
  const [site, setSite] = useState('');
  const [email, setEmail] = useState('');
  const [atlToken, setAtlToken] = useState('');
  const [notionToken, setNotionToken] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api.integrations().then((s) => {
      setStatus(s);
      setSite(s.atlassian?.site ?? '');
      setEmail(s.atlassian?.email ?? '');
    });
  }, []);

  async function save(body: unknown, label: string) {
    setMessage(null);
    try {
      setStatus(await api.saveIntegrations(body));
      setAtlToken('');
      setNotionToken('');
      setMessage({ ok: true, text: label });
    } catch (e) {
      setMessage({ ok: false, text: errorText(e) });
    }
  }

  const connected = <Token label="연결됨" size="sm" color="green" />;
  return (
    <VStack gap={5}>
      <SettingsCard title="Confluence · Jira">
        <SettingsRow
          title="Atlassian 주소"
          titleAccessory={status?.atlassian ? connected : undefined}
          icon={GlobeAltIcon}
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
          description="id.atlassian.com → 보안 → API 토큰에서 만듭니다."
          control={
            <TextInput label="Atlassian API 토큰" isLabelHidden size="sm" width={CONTROL_WIDTH} type="password" value={atlToken} onChange={setAtlToken} placeholder={status?.atlassian ? '바꿀 때만 입력' : ''} />
          }
        />
        <ActionRow>
          <Button
            label={status?.atlassian ? '저장' : '연결'}
            variant="primary"
            size="sm"
            isDisabled={!site.trim() || !email.trim() || (!atlToken.trim() && !status?.atlassian)}
            clickAction={() => save({ atlassian: { site, email, token: atlToken } }, 'Atlassian에 연결했습니다.')}
          />
          {status?.atlassian && <Button label="연결 끊기" variant="ghost" size="sm" clickAction={() => save({ atlassian: null }, 'Atlassian 연결을 끊었습니다.')} />}
        </ActionRow>
      </SettingsCard>

      <SettingsCard title="Notion">
        <SettingsRow
          title="내부 통합 토큰"
          titleAccessory={status?.notion ? connected : undefined}
          icon={KeyIcon}
          description="notion.so/my-integrations에서 만들고, 쓸 페이지의 연결(Connections)에 그 통합을 추가하세요."
          control={
            <TextInput label="Notion 내부 통합 토큰" isLabelHidden size="sm" width={CONTROL_WIDTH} type="password" value={notionToken} onChange={setNotionToken} placeholder={status?.notion ? '바꿀 때만 입력' : 'ntn_…'} />
          }
        />
        <ActionRow>
          <Button label={status?.notion ? '저장' : '연결'} variant="primary" size="sm" isDisabled={!notionToken.trim()} clickAction={() => save({ notion: { token: notionToken } }, 'Notion에 연결했습니다.')} />
          {status?.notion && <Button label="연결 끊기" variant="ghost" size="sm" clickAction={() => save({ notion: null }, 'Notion 연결을 끊었습니다.')} />}
        </ActionRow>
      </SettingsCard>
      {message && <Banner status={message.ok ? 'success' : 'error'} title={message.text} isDismissable onDismiss={() => setMessage(null)} />}
    </VStack>
  );
}

function AppPanel() {
  const update = useUpdateCheck();
  const [desktopNotices, setDesktopNotices] = usePref('desktopNotices');
  const [inAppNotices, setInAppNotices] = usePref('inAppNotices');
  const [permission, setPermission] = useState(() => ('Notification' in window ? Notification.permission : 'denied'));

  return (
    <VStack gap={5}>
      <SettingsCard title="알림">
        <SettingsRow
          title="데스크톱 알림"
          icon={ComputerDesktopIcon}
          description={
            permission === 'denied'
              ? '시스템 설정에서 이 앱의 알림이 꺼져 있습니다. 켜야 알림이 뜹니다.'
              : '창이 뒤에 있을 때 토론이 끝나거나 의견을 고를 차례가 되면 알리고, Dock 아이콘에 숫자를 띄웁니다.'
          }
          control={
            permission === 'default' ? (
              <Button label="알림 허용" variant="secondary" size="sm" clickAction={async () => setPermission(await Notification.requestPermission())} />
            ) : (
              <Switch label="데스크톱 알림" isLabelHidden value={desktopNotices && permission === 'granted'} isDisabled={permission !== 'granted'} onChange={setDesktopNotices} />
            )
          }
        />
        <SettingsRow
          title="화면 안 알림"
          icon={BellIcon}
          description="다른 화면을 보고 있을 때 오른쪽 아래에 잠깐 띄웁니다."
          control={<Switch label="화면 안 알림" isLabelHidden value={inAppNotices} onChange={setInAppNotices} />}
        />
      </SettingsCard>

      {update && (
        <SettingsCard title="업데이트">
          <SettingsRow title={`Grusoop ${update.current}`} icon={ArrowPathIcon} description={update.text} control={update.action} />
        </SettingsCard>
      )}

      <SettingsCard title="단축키">
        <SettingsRow title="빠른 이동" icon={MagnifyingGlassIcon} description="새 토론·리뷰, 설정, 지난 기록을 이름으로 찾아갑니다." control={<Kbd keys="mod+k" />} />
        <SettingsRow title="설정 열기" icon={CommandLineIcon} control={<Kbd keys="mod+," />} />
      </SettingsCard>

      <SettingsCard title="데이터">
        <SettingsRow title="기록 저장 위치" icon={FolderIcon} description="토론·리뷰 기록, 첨부 이미지, 사용량, 연동 토큰은 이 PC에만 저장됩니다." control={<span className="mono settings-path">~/.ai-council</span>} />
        <SettingsRow title="AI에 보내는 내용" icon={SparklesIcon} description="토론 주제, 참고자료, 리뷰할 문서는 이 PC에 로그인된 AI 프로그램이 각 AI 회사로 직접 보냅니다. Grusoop 서버를 거치지 않습니다." />
      </SettingsCard>
    </VStack>
  );
}

function PanelBody({ panel }: { panel: PanelId }) {
  switch (panel) {
    case 'agents':
      return <AgentsPanel />;
    case 'install':
      return <InstallPanel />;
    case 'usage':
      return <UsagePanel />;
    case 'chat':
      return <ChatPanel />;
    case 'personas':
      return <PersonasPanel />;
    case 'roles':
      return <RolesPanel />;
    case 'templates':
      return <TemplatesPanel />;
    case 'integrations':
      return <IntegrationsPanel />;
    case 'app':
      return <AppPanel />;
  }
}

/* ------------------------------------------------------------------ *
 * 검색
 * ------------------------------------------------------------------ */

function useSettingsSearch(onSelectPanel: (panel: PanelId) => void) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const q = query.trim().toLowerCase();
  const isActive = q.length > 0;
  const results = useMemo(
    () =>
      isActive
        ? SEARCHABLE.filter((s) => `${s.title} ${s.description} ${s.keywords ?? ''} ${panelConfig(s.panel).label}`.toLowerCase().includes(q))
        : [],
    [isActive, q],
  );
  useEffect(() => setActiveIndex(0), [q]);

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape' && query) {
      // 첫 Esc는 검색어만 지우고, 두 번째 Esc가 창을 닫는다
      event.preventDefault();
      event.stopPropagation();
      setQuery('');
      return;
    }
    if (!isActive || !results.length) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActiveIndex((i) => (i + 1) % results.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActiveIndex((i) => (i - 1 + results.length) % results.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const r = results[activeIndex];
      if (r) onSelectPanel(r.panel);
    }
  };

  return { query, setQuery, isActive, results, activeIndex, setActiveIndex, onKeyDown, activeId: isActive && results.length ? `settings-search-result-${activeIndex}` : undefined };
}

type SettingsSearch = ReturnType<typeof useSettingsSearch>;

function SearchInput({ search }: { search: SettingsSearch }) {
  return (
    <TextInput
      label="설정 검색"
      isLabelHidden
      placeholder="설정 검색"
      size="sm"
      width="100%"
      hasClear
      startIcon={MagnifyingGlassIcon}
      role="combobox"
      aria-autocomplete="list"
      aria-controls="settings-search-results"
      aria-expanded={search.isActive ? search.results.length > 0 : false}
      aria-activedescendant={search.activeId}
      value={search.query}
      onChange={search.setQuery}
      onKeyDown={search.onKeyDown}
    />
  );
}

function SearchResults({ search, onSelectPanel }: { search: SettingsSearch; onSelectPanel: (p: PanelId) => void }) {
  if (!search.results.length) {
    return (
      <VStack id="settings-search-results" gap={0.5} padding={2}>
        <Text type="label">맞는 설정이 없습니다</Text>
        <Text type="supporting" color="secondary">
          연결 테스트, 관점, 토큰, 알림처럼 찾아 보세요.
        </Text>
      </VStack>
    );
  }
  return (
    <VStack as="ul" gap={0} id="settings-search-results" role="listbox" aria-label="검색 결과" isScrollable>
      {search.results.map((s, i) => (
        <ListItem
          key={`${s.panel}-${s.title}`}
          id={`settings-search-result-${i}`}
          role="option"
          aria-selected={i === search.activeIndex}
          label={s.title}
          description={`${panelConfig(s.panel).label} · ${s.description}`}
          startContent={<Icon icon={s.icon} size="sm" color="secondary" />}
          endContent={<Icon icon={ChevronRightIcon} size="sm" color="secondary" />}
          isSelected={i === search.activeIndex}
          onMouseEnter={() => search.setActiveIndex(i)}
          onClick={() => onSelectPanel(s.panel)}
        />
      ))}
    </VStack>
  );
}

/* ------------------------------------------------------------------ *
 * 창 틀: 넓은 화면은 왼쪽 메뉴 + 오른쪽 패널, 좁은 화면은 탭 한 줄 + 패널
 * ------------------------------------------------------------------ */

function PanelHeading({ panel }: { panel: PanelId }) {
  const c = panelConfig(panel);
  return (
    <VStack gap={0.5}>
      <Heading level={2}>{c.label}</Heading>
      <Text type="supporting" color="secondary">
        {c.description}
      </Text>
    </VStack>
  );
}

function CloseButton({ onClose }: { onClose: () => void }) {
  return <IconButton label="닫기" variant="ghost" size="sm" icon={<Icon icon="close" size="sm" />} onClick={onClose} />;
}

export function SettingsDialog({ panel, onSelectPanel, onClose }: { panel: PanelId; onSelectPanel: (p: PanelId) => void; onClose: () => void }) {
  const titleId = useId();
  const isNarrow = useMediaQuery('(max-width: 640px)');
  const search = useSettingsSearch((p) => select(p));

  function select(p: PanelId) {
    onSelectPanel(p);
    search.setQuery('');
  }

  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={1040} maxHeight="min(760px, calc(100dvh - 2rem))" padding={0} aria-labelledby={titleId}>
      <div className="settings-shell">
        {isNarrow ? (
          <VStack gap={0} height="100%">
            <HStack gap={2} align="center" paddingInline={3} paddingBlock={3}>
              <StackItem size="fill">
                <Text type="label" as="h1" id={titleId}>
                  설정
                </Text>
              </StackItem>
              <CloseButton onClose={onClose} />
            </HStack>
            <Divider />
            <VStack paddingInline={3} paddingBlock={2}>
              <SearchInput search={search} />
            </VStack>
            {search.isActive ? (
              <VStack paddingInline={3} isScrollable>
                <SearchResults search={search} onSelectPanel={select} />
              </VStack>
            ) : (
              <>
                <HStack as="nav" aria-label="설정 영역" gap={1} wrap="nowrap" isScrollable paddingInline={3} paddingBlock={2}>
                  {PANELS.map((p) => (
                    <Button key={p.id} label={p.label} icon={<Icon icon={p.icon} size="sm" />} variant={p.id === panel ? 'secondary' : 'ghost'} size="sm" onClick={() => select(p.id)} />
                  ))}
                </HStack>
                <Divider />
                <StackItem size="fill">
                  <div className="settings-panel settings-narrow-body">
                    <VStack gap={4}>
                      <PanelHeading panel={panel} />
                      <PanelBody panel={panel} />
                    </VStack>
                  </div>
                </StackItem>
              </>
            )}
          </VStack>
        ) : (
          <Layout
            start={
              <SideNav
                aria-label="설정 영역"
                style={{ flexShrink: 0 }}
                header={
                  <HStack gap={2} align="center" paddingInline={2} minHeight={32}>
                    <Heading level={4} id={titleId}>
                      설정
                    </Heading>
                  </HStack>
                }
                topContent={<SearchInput search={search} />}
              >
                {search.isActive ? (
                  <SearchResults search={search} onSelectPanel={select} />
                ) : (
                  PANEL_GROUPS.map((g) => (
                    <SideNavSection key={g.label} title={g.label} style={{ paddingBlock: 'var(--spacing-2, 8px)' }}>
                      {g.panels.map((p) => (
                        <SideNavItem key={p.id} label={p.label} icon={<Icon icon={p.icon} size="sm" color="primary" />} isSelected={p.id === panel} onClick={() => select(p.id)} />
                      ))}
                    </SideNavSection>
                  ))
                )}
              </SideNav>
            }
            content={
              <LayoutContent isScrollable padding={4}>
                {/* 닫기 버튼은 패널이 스크롤돼도 오른쪽 위에 남는다 */}
                <div className="settings-close">
                  <div>
                    <CloseButton onClose={onClose} />
                  </div>
                </div>
                <div className="settings-panel">
                  <VStack gap={4}>
                    <HStack gap={2} align="start">
                      <StackItem size="fill">
                        <PanelHeading panel={panel} />
                      </StackItem>
                      <VStack aria-hidden="true" width={32} />
                    </HStack>
                    <PanelBody panel={panel} />
                  </VStack>
                </div>
              </LayoutContent>
            }
          />
        )}
      </div>
    </Dialog>
  );
}
