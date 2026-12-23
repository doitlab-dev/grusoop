// 로컬 서버(app/server)와 주고받는 데이터 형태와 호출 함수
import { desktop } from './desktop';
import type { ShareAccess, ShareComment, ShareExpiryDays, ShareSnapshot, ShareStatus } from './share-types';

// 로컬 API 토큰: 앱(또는 터미널로 띄운 서버)이 화면 주소에 ?t=<토큰>으로 넘긴다.
// 처음 읽을 때 이 탭에 기억해 두고 주소창에서는 지운다. 모든 /api 요청에 붙인다.
const TOKEN_KEY = 'grusoop.apiToken';
const apiToken = (() => {
  try {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = params.get('t');
    if (fromUrl) {
      sessionStorage.setItem(TOKEN_KEY, fromUrl);
      params.delete('t');
      const rest = params.toString();
      window.history.replaceState(null, '', `${window.location.pathname}${rest ? `?${rest}` : ''}${window.location.hash}`);
      return fromUrl;
    }
    return sessionStorage.getItem(TOKEN_KEY) ?? '';
  } catch {
    return '';
  }
})();

// EventSource·이미지처럼 헤더를 붙일 수 없는 주소에는 ?t=로 붙인다
export function withToken(path: string) {
  if (!apiToken) return path;
  return `${path}${path.includes('?') ? '&' : '?'}t=${encodeURIComponent(apiToken)}`;
}
const tokenHeader: Record<string, string> = apiToken ? { 'X-Grusoop-Token': apiToken } : {};

export type AgentStatus = 'ready' | 'untested' | 'login' | 'error' | 'blocked' | 'not-installed';

export interface Agent {
  id: string;
  name: string;
  cmd: string;
  homepage: string | null;
  installed: boolean;
  runnable: boolean; // 토론·리뷰에 바로 쓸 수 있음
  experimental: boolean; // 문서로만 확인하고 이 앱에서 직접 시험하지 않은 AI
  readonly: 'flags' | 'none'; // none: 파일 수정·명령 실행을 막는 옵션이 문서에 없음
  allowed: boolean; // readonly가 none인 AI를 사용자가 허용했는지
  installable: boolean; // 앱이 대신 설치할 수 있음
  loginable: boolean; // 앱 안에서 로그인할 수 있음
  images: boolean; // 첨부 이미지를 볼 수 있는 AI
  writable: boolean; // CLI 채팅에서 작업 폴더 안에 파일을 만들고 고칠 수 있는 AI (쓰기 모드)
  vendor: string | null;
  account: string | null;
  note: string | null;
  status: AgentStatus;
  lastError: string | null;
}

export interface Model {
  id: string;
  label: string;
}

export interface Persona {
  id: string;
  name: string;
  description: string;
}

// 페르소나: 어떤 역할과 성향으로 판단하는가 (관점은 무엇을 중심으로 판단하는가)
export interface Role {
  id: string;
  name: string;
  title: string; // 직무·역할
  career: string; // 경력
  expertise: string; // 전문 분야
  tendency: string; // 판단 성향
  guide: string; // 상세 행동 지침
}

// 화면에 보일 모델 이름: claude-opus-5-5 → Opus 5.5, opus → Opus (최신), 나머지는 그대로
export function modelLabel(id?: string | null) {
  if (!id) return '';
  const m = id.match(/^claude-(opus|sonnet|haiku|fable)-(\d+)(?:-(\d+))?/);
  if (/^(opus|sonnet|haiku|fable)$/.test(id)) return `${id[0].toUpperCase()}${id.slice(1)} (최신)`;
  if (m) return `${m[1][0].toUpperCase()}${m[1].slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}`;
  return id;
}

// 화면에 보일 참가자 설정: '페르소나 · 관점'
export function seatTag(seat?: { persona?: Persona | null; role?: Role | null } | null) {
  return [seat?.role?.name, seat?.persona?.name].filter(Boolean).join(' · ') || '자유 관점';
}

// 토론 참가자·리뷰어·사회자·수정 담당 공통
export interface Seat {
  agentId: string;
  model: string;
  label: string;
  persona?: Persona | null;
  role?: Role | null; // 페르소나
  key?: string;
  left?: boolean; // 토론 이어가기에서 뺀 참가자 (앞선 발언은 남는다)
}

export interface DebateSummary {
  recommendation?: string;
  rationale?: string;
  agreements?: string[];
  nextActions?: string[];
  disagreements?: { issue: string; positions: Record<string, string> }[];
  error?: string;
}

export interface ReviewItem {
  id: string;
  reviewer: string;
  severity: '중요' | '보통' | '제안';
  location: string;
  text: string;
  decision?: string; // 어긋난 지난 결정의 토론 id
  quote?: string; // 의견이 가리키는 문서 속 문장 (예전 리뷰에는 없다)
  common?: boolean;
}

export interface TranscriptEntry {
  round: number;
  speaker: string; // 참가자 key, 'user', 또는 'moderator'(사회자 진행 방식의 라운드 정리)
  name?: string;
  text: string;
  summary?: string | null; // 발언 한 줄 요약 (예전 기록에는 없다)
  to?: string; // 사용자가 특정 참가자에게 한 질문이면 그 참가자의 key
  reply?: boolean; // 사용자 질문에 대한 답변
  questions?: { to: string; question: string }[]; // 사회자가 다음 라운드에 던진 질문
  consensus?: boolean; // 사회자가 합의됐다고 보고 일찍 끝냄
  continuation?: boolean; // 결론에 만족하지 않아 이어서 토론하자며 남긴 요청
}

// 이어서 토론하기 전의 결론 (afterRound 라운드까지의 토론으로 낸 것)
export interface Conclusion {
  summary: DebateSummary;
  afterRound: number;
  direction?: string;
}

// 첨부 이미지 (서버에 저장된 파일)
export interface ImageRef {
  name: string;
  file: string;
  mediaType: string;
}

// 보내기 전의 첨부 이미지
export interface ImageUpload {
  name: string;
  base64: string;
}

// 토론 결론으로 쓴 기획서 초안 (여러 AI가 쓰면 나란히 비교)
export interface Draft {
  writer: Seat;
  name?: string;
  text?: string;
  error?: string;
  limited?: boolean;
}

export interface DraftSet {
  at: string;
  drafts: Draft[];
}

// 수정본 한 판. source: 의견을 골라 원본을 고쳤는지(items), 수정본에 단 코멘트로 고쳤는지(comments)
export interface Version {
  n: number;
  source: 'items' | 'comments' | 'file'; // file: 밖에서 고친 파일을 들여온 것
  fileName?: string;
  text: string;
  itemIds: string[];
  comments?: Comment[];
  extra?: string;
  base: number; // 고치기 전 버전 (0이면 원본)
  editor?: Seat;
  editors?: Seat[];
  at: string | null;
  check?: VersionCheck; // 반영 확인 결과
}

// 반영 확인: 수정본에 반영하기로 한 의견마다 리뷰어가 다시 본 판정
export type CheckState = 'resolved' | 'partial' | 'unresolved';
export interface VersionCheck {
  at: string;
  total: number;
  results: Record<string, { state: CheckState; reason: string; reviewer: string }>;
  errors: { reviewer: string; message: string; limited?: boolean }[];
}

// 리뷰에서 대조한 지난 결정 (고른 때의 내용)
export interface ReviewDecision {
  key: string;
  id: string; // 토론 id
  title: string;
  status: Exclude<DecisionStatus, 'open'>;
  recommendation: string;
  rationale: string;
  memo: string;
  decidedAt: string | null;
}

// 엇갈린 의견: 한쪽을 따르면 다른 쪽을 따르기 어려운 의견 묶음
export interface Conflict {
  id: string;
  topic: string;
  sides: { itemIds: string[]; claim: string; gain: string; cost: string }[];
  decided: { text: string; debateId: string | null; at: string } | null; // 토론으로 정한 결론
}

// 모의실험: 상황마다 AI들이 문서만 보고 따로 낸 답
export interface SimCase {
  id: string;
  q: string;
  answers?: { reviewer: string; answer: string; quote: string; missing: boolean }[];
  agree?: 'same' | 'split' | 'missing' | 'unknown';
  why?: string;
}

export interface Simulation {
  cases: SimCase[];
  errors?: string[];
  at: string | null; // null이면 상황만 만들고 아직 돌리지 않았다
  version?: number; // 시험한 수정본 (0이면 원본)
}

// 수정본의 특정 부분(quote)에 단 요청
export interface Comment {
  quote: string;
  note: string;
}

export interface Candidate {
  editor: Seat;
  text?: string;
  error?: string;
  limited?: boolean;
}

// 리뷰 요청 템플릿. personaIds는 리뷰어 순서대로 적용할 관점
export interface Template {
  id: string;
  name: string;
  request: string;
  personaIds?: string[];
}

// AI 조합 프리셋: 자리마다 AI·모델·관점·페르소나, 토론이면 라운드·발언 순서·사회자까지
export interface PresetSeat {
  agentId: string;
  model: string;
  personaId?: string | null;
  roleId?: string | null;
}

// 자료함 항목 (always: 시작할 때 처음부터 골라 둘 기본 맥락)
export interface LibraryItem {
  id: string;
  name: string;
  text: string;
  always: boolean;
  updatedAt?: string;
}

export interface Preset {
  id: string;
  name: string;
  seats: PresetSeat[];
  rounds?: number;
  order?: string;
  moderator?: { agentId: string; model: string } | null;
}

// 주제 다듬기 결과: 짧은 질문(답 예시 포함)과 고쳐 쓴 글
export interface TopicRefinement {
  questions: { q: string; options: string[] }[];
  topic: string;
}

export interface DebateInfo {
  id: string;
  topic: string;
  participants: Seat[];
  rounds: number;
  order: 'sequential' | 'parallel' | 'moderated';
  moderator: Seat;
  status: 'running' | 'interrupted' | 'done' | 'error';
  transcript: TranscriptEntry[];
  summary: DebateSummary | null;
  createdAt: string;
  images: ImageRef[];
  drafts: DraftSet | null;
  qna: QnaSet | null;
  conclusions: Conclusion[];
  fromReview: FromReview | null;
}

// 리뷰의 엇갈린 의견을 정하려고 연 토론: 결론을 돌려보낼 곳
export interface FromReview {
  reviewId: string;
  conflictId: string;
  title: string;
}

// 예상 질문 Q&A (토론 결과를 보고할 때 받을 만한 질문과 답변 초안)
export interface QnaSet {
  at: string;
  by: Seat;
  // open: 토론에서 답이 안 나와 더 정해야 하는 질문
  items: { view: string; question: string; answer: string; open?: boolean }[];
}

export interface ReviewInfo {
  id: string;
  title: string;
  docName: string;
  docText: string;
  request: string;
  reviewers: Seat[];
  items: ReviewItem[];
  versions: Version[];
  // 의견 id → 미반영 사유
  skipNotes: Record<string, string>;
  candidates: { version: Partial<Version>; results: Candidate[] } | null;
  status: 'reviewing' | 'interrupted' | 'selecting' | 'revising' | 'choosing' | 'done';
  createdAt: string;
  images: ImageRef[];
  parts: number; // 문서를 나눠 검토한 부분 수
  source: { name: string; size: number } | null; // 올린 원본 파일 (있으면 CLI로 넘겨 원래 형식대로 고칠 수 있다)
  sourcePath: string | null; // 데스크톱 앱에서 원본이 있던 경로
  reviewerStatus: Record<string, { state: 'pending' | 'running' | 'done' | 'error'; message?: string; limited?: boolean; empty?: boolean }>;
  reviseError: string | null;
  checking: number | null; // 반영 확인 중인 수정본 번호
  checkError: { n: number; message: string } | null;
  mode: 'review' | 'simulate'; // simulate: 검토 없이 모의실험만
  decisions: ReviewDecision[];
  conflicts: Conflict[] | null; // null이면 아직 찾지 않았다
  findingConflicts: boolean;
  conflictError: string | null;
  sim: Simulation | null;
  simulating: 'cases' | 'answers' | 'compare' | null;
  simError: string | null;
}

export interface Usage {
  agentId: string;
  today: number;
  week: number;
  failures: number;
  avgSeconds: number | null;
  lastLimit: { at: string; message: string } | null;
  tokensWeek?: UsageTokens; // 최근 7일
  tokensMonth?: UsageTokens; // 최근 30일
}

// CLI가 알려 준 토큰 수와 예상 비용 (counted: 토큰을 알려 준 호출 수)
export interface UsageTokens {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  cost: number;
  counted: number;
  calls: number;
}

export interface IntegrationStatus {
  // check: 마지막으로 접속해 본 결과. 예전 버전에서 연결했으면 없다. true 쓸 수 있음 · false 없음 · null 모름
  atlassian: { site: string; email: string; check: { error?: string; account?: string; jira?: boolean | null; confluence?: boolean | null } | null } | null;
  notion: { connected: boolean; check: { error?: string; account?: string; workspace?: string; pages?: boolean | null } | null } | null;
}

// CLI 실행 기록: 실행한 명령, AI의 생각, 실행 단계(명령 실행·출력·안내·오류 출력)
export interface CliStep {
  kind: 'info' | 'tool' | 'output' | 'stderr' | 'error';
  text: string;
}

export interface CliRun {
  command: string;
  thought: string;
  steps: CliStep[];
  ms?: number;
}

// 답을 쓰는 중인 CLI의 지금까지 출력
export interface CliLive extends CliRun {
  seat: Seat;
  text: string;
  writing?: boolean; // 쓰기 모드로 실행 중
}

// CLI 채팅 작업 폴더의 파일
export interface WorkFile {
  path: string; // 작업 폴더 기준 경로 (/로 구분)
  size: number;
  mtime: string;
}

// 실시간 출력 조각 (서버 runAgent의 onEvent)
export type CliEvent =
  | { type: 'start'; command: string }
  | { type: 'delta' | 'replace' | 'thought'; text: string }
  | ({ type: 'step' } & CliStep);

// AI 채팅 메시지. error: 답을 받지 못한 자리 (AI에게 다시 보내는 대화에는 넣지 않는다)
export interface ChatMessage {
  role: 'user' | 'assistant' | 'error';
  text: string;
  images?: ImageRef[];
  seat?: Seat;
  limited?: boolean;
  stopped?: boolean; // 사용자가 중지함 (assistant면 중지 전까지 나온 답)
  wrote?: boolean; // 쓰기 모드로 답함 (작업 폴더의 파일을 만들거나 고쳤을 수 있다)
  run?: CliRun;
  at: string;
}

export interface ChatInfo {
  id: string;
  title: string;
  seat: Seat; // 다음 메시지에 답할 AI
  messages: ChatMessage[];
  status: 'idle' | 'running';
  createdAt: string;
  workspace: string | null; // 작업 폴더 경로
  mode: AgentView; // 처음에 연 방식 (화면이 이 탭으로 연다)
  handoff: Handoff | DebateHandoff | null; // 문서 리뷰나 토론에서 넘어온 작업
}

// 토론 결과 → CLI: 토론 이력과 결론
export interface DebateHandoff {
  kind: 'debate';
  debateId: string;
  topic: string;
  recommendation: string;
  nextActions: string[];
  participants: string[];
  started: boolean; // CLI에 맥락을 넘겼는지 (첫 메시지나 터미널)
}

// 문서 리뷰 → CLI: 고른 의견과 원본 복사본
export interface Handoff {
  kind: 'review';
  reviewId: string;
  docName: string;
  format: 'text' | 'office' | 'unsupported';
  sourcePath: string | null;
  total: number; // 리뷰 의견 전체 수
  picked: number; // 반영하기로 고른 의견 수
  items: { severity: string; location: string; text: string; reviewer: string }[];
  extra: string;
  copy: { name: string } | null; // 만든 복사본 (작업 폴더 안)
  started: boolean; // CLI에게 수정을 맡겼는지
  restored: number; // CLI가 바꾼 원본을 되돌린 횟수
}

// 앱 설정: 처음 실행 안내를 마쳤는지, 새 토론·리뷰·채팅에 먼저 고를 메인 AI, CLI 채팅 작업 폴더를 만들 위치
export interface AppSettings {
  onboarded: boolean;
  mainAgent: { agentId: string; model: string } | null;
  workspaceRoot: string | null; // null이면 기본 위치(workspaceDefault)
  workspaceDefault?: string; // 서버가 알려 주는 기본 위치 (저장하지 않는다)
  agentView: AgentView; // 에이전트 열기 기본 방식
  agentViews: Record<string, AgentView>; // AI별로 다르게 정한 방식
  terminalIdleMinutes: number; // 앱 안 터미널을 이 시간(분) 동안 안 쓰면 끝낸다. 0이면 끄지 않는다
  seenWhatsNew?: string; // 새 기능 안내를 본 버전
  cliUpdates: CliUpdateMode;
}

// AI CLI 업데이트: 끔, 새 버전을 알림, AI가 쉬는 동안 저절로
export type CliUpdateMode = 'off' | 'notify' | 'auto';
export interface CliUpdate {
  id: string;
  name: string;
  installed: string;
  latest: string | null;
  error: string | null;
  available: boolean;
  updating: boolean;
}
export interface CliUpdates {
  mode: CliUpdateMode;
  checked: boolean;
  items: CliUpdate[];
}

// 에이전트 열기 방식: 채팅 화면, 또는 각 AI의 CLI를 그대로 띄운 앱 안 터미널
export type AgentView = 'chat' | 'terminal';

// 이 AI를 새로 열 때의 방식 (AI별로 정한 것이 먼저)
export const viewFor = (settings: AppSettings | null, agentId: string): AgentView => settings?.agentViews?.[agentId] ?? settings?.agentView ?? 'chat';

// 앱 전체 알림 (토론 끝남, 의견 고를 차례, 실패 등)
export interface Notice {
  id: string;
  kind: 'debate' | 'review' | 'chat' | 'ideation';
  title: string;
  body: string;
  error?: boolean;
  at: string;
}

export interface HistoryEntry {
  id: string;
  kind: 'debate' | 'review' | 'chat' | 'ideation';
  createdAt: string;
  title: string;
  meta: string;
  agents: HistoryAgent[];
  running?: boolean;
  interrupted?: boolean; // 앱이 꺼져 멈춘 토론·리뷰
  waiting?: boolean; // 사용자 차례 (리뷰 의견 고르기, 정리 전 아이데이션)
}

export interface HistoryAgent {
  id: string;
  label: string;
}

export interface HistoryRecord extends HistoryEntry {
  data: Record<string, unknown>;
}

// 기록 정리: 프로젝트 묶음과 상단 고정
export interface Project {
  id: string;
  name: string;
  createdAt: string;
}

export interface Organize {
  projects: Project[];
  members: Record<string, string>; // 기록 id → 프로젝트 id
  pinned: string[];
}

export interface SearchHit {
  id: string;
  kind: HistoryEntry['kind'];
  title: string;
  createdAt: string;
  where: string; // 어디서 찾았는지 (제목, 발언, 결론, 의견, 메시지 …)
  snippet: string;
}

export type DecisionStatus = 'open' | 'confirmed' | 'onhold' | 'dropped';

export interface Decision {
  id: string;
  title: string;
  topic: string;
  createdAt: string;
  recommendation: string;
  rationale: string;
  agreements: string[];
  nextActions: string[];
  status: DecisionStatus;
  memo: string;
  done: number[];
  tickets: Record<string, JiraTicket>;
  decidedAt: string | null;
  projectId: string | null;
}

export interface JiraTicket {
  key: string;
  url: string;
}

// 토론 하나의 결정 상태와 다음 할 일 체크리스트
export interface DecisionMark {
  status: DecisionStatus;
  memo: string;
  done: number[];
  tickets: Record<string, JiraTicket>;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { 'Content-Type': 'application/json', ...tokenHeader, ...init?.headers },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `요청 실패 (${res.status})`);
  return body as T;
}

const post = <T>(path: string, data: unknown) => request<T>(path, { method: 'POST', body: JSON.stringify(data) });

export const api = {
  agents: () => request<Agent[]>('/api/agents'),
  models: (id: string) => request<Model[]>(`/api/agents/${id}/models`),
  testAgent: (id: string, model: string) => post<{ ok: boolean; error?: string }>(`/api/agents/${id}/test`, { model }),
  login: (id: string, cols: number, rows: number) => post<{ termId: string }>(`/api/agents/${id}/login`, { cols, rows }),
  allowAgent: (id: string, allowed: boolean) => request(`/api/agents/${id}/allow`, { method: 'PUT', body: JSON.stringify({ allowed }) }),
  install: (id: string) => post<{ ok: boolean; manual?: boolean; homepage?: string; error?: string }>(`/api/agents/${id}/install`, {}),
  cliUpdates: (force = false) => request<CliUpdates>(`/api/cli-updates${force ? '?force=1' : ''}`),
  updateCli: (id: string) => post<{ ok: boolean; version?: string; error?: string }>(`/api/cli-updates/${id}`, {}),
  personas: () => request<Persona[]>('/api/personas'),
  savePersonas: (list: Persona[]) => request('/api/personas', { method: 'PUT', body: JSON.stringify(list) }),
  roles: () => request<Role[]>('/api/roles'),
  saveRoles: (list: Role[]) => request('/api/roles', { method: 'PUT', body: JSON.stringify(list) }),
  parseFile: (name: string, base64: string) => post<{ name: string; text: string }>('/api/files/parse', { name, base64 }),
  startDebate: (body: unknown) => post<{ id: string }>('/api/debates', body),
  debate: (id: string) => request<DebateInfo>(`/api/debates/${id}`),
  review: (id: string) => request<ReviewInfo>(`/api/reviews/${id}`),
  interject: (id: string, text: string, to: string | null = null) => post(`/api/debates/${id}/interject`, { text, to }),
  drafts: (id: string, writers: Seat[]) => post<DraftSet>(`/api/debates/${id}/drafts`, { writers }),
  debateQna: (id: string, seat: Seat | null) => post<QnaSet>(`/api/debates/${id}/qna`, { seat }),
  replaceDebateSeat: (id: string, key: string, seat: Seat) => post(`/api/debates/${id}/seat`, { key, seat }),
  continueDebate: (id: string, rounds: number, direction: string, participants?: Seat[], extra?: { context?: string; images?: ImageUpload[] }) =>
    post(`/api/debates/${id}/continue`, { rounds, direction, participants, ...extra }),
  templates: () => request<Template[]>('/api/templates'),
  library: () => request<LibraryItem[]>('/api/library'),
  // 자료 하나 추가(id 빈 글자)·수정. 저장된 전체 목록과 그 자료의 id를 돌려준다.
  saveLibraryItem: (item: LibraryItem) => request<{ id: string; list: LibraryItem[] }>('/api/library', { method: 'POST', body: JSON.stringify(item) }),
  deleteLibraryItem: (id: string) => request<LibraryItem[]>(`/api/library/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  presets: () => request<Preset[]>('/api/presets'),
  savePresets: (list: Preset[]) => request<Preset[]>('/api/presets', { method: 'PUT', body: JSON.stringify(list) }),
  refineTopic: (body: { kind: 'debate' | 'review'; topic: string; agentId: string; model?: string; answers?: { q: string; a: string }[] }) =>
    post<TopicRefinement>('/api/refine-topic', body),
  saveTemplates: (list: Template[]) => request('/api/templates', { method: 'PUT', body: JSON.stringify(list) }),
  renameHistory: (id: string, title: string) => request(`/api/history/${id}`, { method: 'PATCH', body: JSON.stringify({ title }) }),
  deleteHistory: (id: string) => request(`/api/history/${id}`, { method: 'DELETE' }),
  searchHistory: (q: string, kind?: string, signal?: AbortSignal) =>
    request<SearchHit[]>(`/api/history/search?q=${encodeURIComponent(q)}${kind ? `&kind=${kind}` : ''}`, { signal }),
  organize: () => request<Organize>('/api/organize'),
  createProject: (name: string) => post<Project>('/api/projects', { name }),
  renameProject: (pid: string, name: string) => request<Project>(`/api/projects/${pid}`, { method: 'PATCH', body: JSON.stringify({ name }) }),
  deleteProject: (pid: string) => request(`/api/projects/${pid}`, { method: 'DELETE' }),
  setRecordProject: (id: string, projectId: string | null) => request(`/api/history/${id}/project`, { method: 'PUT', body: JSON.stringify({ projectId }) }),
  setRecordPinned: (id: string, pinned: boolean) => request(`/api/history/${id}/pin`, { method: 'PUT', body: JSON.stringify({ pinned }) }),
  decisions: () => request<Decision[]>('/api/decisions'),
  decision: (id: string) => request<DecisionMark>(`/api/decisions/${id}`),
  saveDecision: (id: string, patch: { status?: DecisionStatus; memo?: string; done?: number[]; tickets?: Record<string, JiraTicket> }) =>
    request<{ status?: DecisionStatus; memo?: string; updatedAt: string }>(`/api/decisions/${id}`, { method: 'PUT', body: JSON.stringify(patch) }),
  shareStatus: (id: string) => request<ShareStatus>(`/api/shares/${id}`),
  // 링크를 열 때(link)는 지금까지의 내용을 함께 올린다. 나만(private)으로 바꾸면 공유 서버의 내용이 지워진다.
  // expiresInDays: 링크 유지 기간을 바꿀 때만 준다 (주지 않으면 지금 기간 그대로)
  // password: 열람 암호 (null이면 해제, 주지 않으면 그대로)
  setShare: (id: string, access: ShareAccess, snapshot?: ShareSnapshot, expiresInDays?: ShareExpiryDays, password?: string | null) =>
    request<ShareStatus>(`/api/shares/${id}`, { method: 'PUT', body: JSON.stringify({ access, snapshot, expiresInDays, password }) }),
  // 링크를 받은 사람이 남긴 의견
  shareComments: (id: string) => request<ShareComment[]>(`/api/shares/${id}/comments`),
  deleteShareComment: (id: string, commentId: string) => request<ShareComment[]>(`/api/shares/${id}/comments/${commentId}`, { method: 'DELETE' }),
  stopDebate: (id: string) => post(`/api/debates/${id}/stop`, {}),
  resumeDebate: (id: string, finish = false) => post(`/api/debates/${id}/resume`, { finish }),
  // 밖에서 고친 파일을 올려 반영됐는지 확인받는다
  checkFile: (id: string, body: { name: string; base64: string; itemIds: string[] }) => post(`/api/reviews/${id}/file`, body),
  recheckChat: (chatId: string) => post<{ reviewId: string }>(`/api/chats/${chatId}/recheck`, {}),
  findConflicts: (id: string) => post(`/api/reviews/${id}/conflicts`, {}),
  decideConflict: (id: string, conflictId: string, text: string, debateId?: string) => post(`/api/reviews/${id}/conflicts/decide`, { conflictId, text, debateId }),
  simCases: (id: string) => post(`/api/reviews/${id}/sim/cases`, {}),
  simRun: (id: string, cases: string[]) => post(`/api/reviews/${id}/sim/run`, { cases }),
  simToItems: (id: string, caseIds: string[]) => post(`/api/reviews/${id}/sim/items`, { caseIds }),
  stopExtras: (id: string, kind: 'sim' | 'conflicts') => post(`/api/reviews/${id}/extras/stop`, { kind }),
  resumeReview: (id: string) => post(`/api/reviews/${id}/resume`, {}),
  startReview: (body: unknown) => post<{ id: string }>('/api/reviews', body),
  startIdeation: (body: { topic: string; seats: Seat[]; context?: string }) => post<{ id: string }>('/api/ideations', body),
  ideation: (id: string) => request<IdeationInfo>(`/api/ideations/${id}`),
  sayIdeation: (id: string, text: string) => post<{ ok: true }>(`/api/ideations/${id}/say`, { text }),
  continueIdeation: (id: string) => post<{ ok: true }>(`/api/ideations/${id}/continue`, {}),
  stopIdeation: (id: string) => post<{ ok: true }>(`/api/ideations/${id}/stop`, {}),
  wrapIdeation: (id: string) => post<{ ok: true }>(`/api/ideations/${id}/wrap`, {}),
  revise: (id: string, body: unknown) => post(`/api/reviews/${id}/revise`, body),
  handoff: (id: string, body: { itemIds: string[]; extra: string; seat: Seat; mode: AgentView; folder?: string }) => post<{ id: string }>(`/api/reviews/${id}/handoff`, body),
  debateHandoff: (id: string, body: { seat: Seat; mode: AgentView; folder?: string }) => post<{ id: string }>(`/api/debates/${id}/handoff`, body),
  handoffFolder: (id: string, folder: string) => post(`/api/chats/${id}/handoff/folder`, { folder }),
  handoffCopy: (id: string) => post<{ name: string }>(`/api/chats/${id}/handoff/copy`, {}),
  handoffRun: (id: string, body: { seat: Seat; extra?: string }) => post(`/api/chats/${id}/handoff/run`, body),
  refine: (id: string, body: unknown) => post(`/api/reviews/${id}/refine`, body),
  choose: (id: string, text: string, editors: Seat[]) => post(`/api/reviews/${id}/choose`, { text, editors }),
  discardCandidates: (id: string) => post(`/api/reviews/${id}/discard`, {}),
  setSkipNote: (id: string, itemId: string, note: string) => request(`/api/reviews/${id}/skip-note`, { method: 'PUT', body: JSON.stringify({ itemId, note }) }),
  retryReviewer: (id: string, key: string, seat?: Seat) => post(`/api/reviews/${id}/retry`, { key, seat }),
  checkVersion: (id: string, n: number) => post(`/api/reviews/${id}/check`, { n }),
  stopCheck: (id: string) => post(`/api/reviews/${id}/check/stop`, {}),
  usage: () => request<Usage[]>('/api/usage'),
  integrations: () => request<IntegrationStatus>('/api/integrations'),
  saveIntegrations: (body: unknown) => request<IntegrationStatus>('/api/integrations', { method: 'PUT', body: JSON.stringify(body) }),
  importUrl: (url: string) => post<{ name: string; text: string; source: string }>('/api/import/url', { url }),
  testIntegration: (kind: 'atlassian' | 'notion') => post<IntegrationStatus>('/api/integrations/test', { kind }),
  exportConfluence: (body: { parentUrl: string; title: string; markdown: string }) => post<{ url: string }>('/api/export/confluence', body),
  exportNotion: (body: { parentUrl: string; title: string; markdown: string }) => post<{ url: string }>('/api/export/notion', body),
  jiraIssueTypes: (project: string) => request<{ id: string; name: string }[]>(`/api/integrations/jira/issuetypes?project=${encodeURIComponent(project)}`),
  exportJira: (body: { projectKey: string; issueTypeId: string; items: string[]; description?: string }) =>
    post<{ created: { key: string; url: string; summary: string }[]; error?: string }>('/api/export/jira', body),
  settings: () => request<AppSettings>('/api/settings'),
  saveSettings: (patch: Partial<AppSettings>) => request<AppSettings>('/api/settings', { method: 'PUT', body: JSON.stringify(patch) }),
  startChat: (body: { seat: Seat; text?: string; images?: ImageUpload[]; workspace?: string; mode?: AgentView }) => post<{ id: string }>('/api/chats', body),
  openTerm: (id: string, seat: Seat, cols: number, rows: number) => post<{ termId: string; command: string; sandboxed?: boolean }>(`/api/chats/${id}/term`, { seat, cols, rows }),
  chatTerm: (id: string) => request<{ term: { termId: string; command: string } | null }>(`/api/chats/${id}/term`),
  termInput: (termId: string, data: string) => post(`/api/terms/${termId}/input`, { data }),
  termResize: (termId: string, cols: number, rows: number) => post(`/api/terms/${termId}/resize`, { cols, rows }),
  killTerm: (termId: string) => post(`/api/terms/${termId}/kill`, {}),
  chatFiles: (id: string) => request<WorkFile[]>(`/api/chats/${id}/files`),
  chatFile: (id: string, path: string) => request<{ path: string; text: string; clipped?: boolean }>(`/api/chats/${id}/file?path=${encodeURIComponent(path)}`),
  openChatFolder: (id: string) => post(`/api/chats/${id}/open-folder`, {}),
  openChatTerminal: (id: string, seat: Seat) => post<{ command: string; resumed: boolean }>(`/api/chats/${id}/terminal`, { seat }),
  pickFolder: (prompt: string) => post<{ path: string | null }>('/api/pick-folder', { prompt }),
  chat: (id: string) => request<ChatInfo>(`/api/chats/${id}`),
  sendChat: (id: string, body: { text: string; images?: ImageUpload[]; seat?: Seat }) => post(`/api/chats/${id}/messages`, body),
  stopChat: (id: string) => post(`/api/chats/${id}/stop`, {}),
  history: () => request<HistoryEntry[]>('/api/history'),
  historyRecord: (id: string) => request<HistoryRecord>(`/api/history/${id}`),
};

// 폴더 고르기: 데스크톱 앱이면 앱 창의 폴더 고르기, 브라우저면 로컬 서버가 이 PC의 폴더 고르기 창을 띄운다.
// 고르지 않으면 null
export async function chooseFolder(prompt: string) {
  if (desktop?.pickFolder) return desktop.pickFolder();
  return (await api.pickFolder(prompt)).path;
}

// 토론에서 만든 기획서 초안을 새 리뷰 화면으로 넘길 때 쓰는 sessionStorage 키
export const REVIEW_DRAFT_KEY = 'grusoop.reviewDraft';
// 아이데이션에서 고른 아이디어를 새 토론 화면으로 넘길 때
export const DEBATE_DRAFT_KEY = 'grusoop.debateDraft';

// 함께 발굴하기: 예전(카드 방식) 기록의 아이디어
export interface Idea {
  id: string;
  title: string;
  summary: string;
  why?: string;
  by?: string; // 처음 꺼낸 AI의 자리 key (예전 정리에는 없다)
}

// 함께 발굴하기 대화. from: 'user' | 'wrap'(정리) | 'error' | 자리 key(a1, a2…)
export interface IdeationMessage {
  id: string;
  from: string;
  text: string;
  at: string;
  seat?: string;
  ask?: { question: string; options: string[] };
  ideas?: Idea[];
  limited?: boolean;
}

export interface IdeationInfo {
  id: string;
  title: string;
  topic: string;
  seats: Seat[];
  status: 'running' | 'waiting' | 'done';
  createdAt: string;
  typing?: string | null;
  messages: IdeationMessage[];
  // 예전 카드 방식 기록 (읽기 전용)
  legacy?: boolean;
  brief?: string;
  results?: { seat: string; state: 'running' | 'done' | 'error'; ideas: Idea[]; error?: string; limited?: boolean }[];
}

export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

async function downloadFrom(path: string, body: unknown, fileName: string) {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...tokenHeader },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error('DOCX를 만들지 못했습니다.');
  saveBlob(await res.blob(), fileName);
}

export function downloadDocx(markdown: string, fileName: string) {
  return downloadFrom('/api/export/docx', { markdown, fileName }, fileName);
}

// 리뷰 의견 목록: 판정별 표가 든 Word 문서
// applied: 반영한 의견 id (수정본이 있을 때), skipNotes: 미반영 사유 → 둘 중 하나라도 있으면 '반영 여부 · 사유' 칸을 붙인다
export function downloadReviewDocx(docName: string, reviewers: Seat[], items: ReviewItem[], fileName: string, applied: string[] | null = null, skipNotes: Record<string, string> = {}) {
  return downloadFrom('/api/export/review-docx', { docName, reviewers, items, fileName, applied, skipNotes }, fileName);
}

// 리뷰 의견 목록: 엑셀에서 바로 열리는 CSV (한글이 깨지지 않게 BOM을 붙인다)
export function downloadReviewCsv(reviewers: Seat[], items: ReviewItem[], fileName: string, applied: string[] | null = null, skipNotes: Record<string, string> = {}) {
  const who = (key: string) => {
    const r = reviewers.find((x) => x.key === key);
    const tag = [r?.role?.name, r?.persona?.name].filter(Boolean).join(' · ');
    return r ? `${r.label}${tag ? ` · ${tag}` : ''}` : key;
  };
  // =·+·-·@로 시작하는 칸은 엑셀이 수식으로 읽지 않게 앞에 '를 붙인다
  const esc = (v: string) => `"${(/^[=+\-@\t\r]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
  const order = { 중요: 0, 보통: 1, 제안: 2 };
  const rows = [...items]
    .sort((a, b) => order[a.severity] - order[b.severity])
    .map((it) =>
      [it.severity, it.location || '전체', it.text, who(it.reviewer), it.common ? '공통' : '', applied ? (applied.includes(it.id) ? '반영' : '미반영') : '', Object.prototype.hasOwnProperty.call(skipNotes, it.id) ? skipNotes[it.id] : '']
        .map(esc)
        .join(','),
    );
  const csv = ['판정,위치,의견,낸 AI,공통 지적,반영 여부,미반영 사유', ...rows].join('\r\n');
  saveBlob(new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' }), fileName);
}

export const imageUrl = (sessionId: string, img: ImageRef) => withToken(`/api/images/${sessionId}/${img.file}`);

export const IMAGE_ACCEPT = '.png,.jpg,.jpeg,.gif,.webp';
export const isImageFile = (f: File) => /\.(png|jpe?g|gif|webp)$/i.test(f.name);

export async function toUploads(files: File[]): Promise<ImageUpload[]> {
  return Promise.all(files.map(async (f) => ({ name: f.name, base64: await readFileBase64(f) })));
}

export function readFileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

// 서버가 보내는 진행 이벤트를 받는다. 연결이 끊긴 세션이면 onMissing을 부른다.
// 보던 중에 앱(서버)이 꺼지면, 다시 켜질 때까지 기다렸다가 화면을 새로 불러온다.
export function subscribe<E>(path: string, onEvent: (e: E) => void, onMissing: () => void) {
  const source = new EventSource(withToken(path));
  // 연결이 한 번이라도 열렸으면 세션은 있는 것 (이벤트가 아직 없어도). 열리지도 못했으면(404 등) 없는 세션
  let opened = false;
  let retry: ReturnType<typeof setInterval> | undefined;
  source.onopen = () => {
    opened = true;
  };
  source.onmessage = (msg) => {
    opened = true;
    onEvent(JSON.parse(msg.data) as E);
  };
  source.onerror = () => {
    source.close();
    if (!opened) {
      onMissing();
      return;
    }
    if (retry) return;
    retry = setInterval(() => {
      fetch(path.replace(/\/stream$/, ''), { headers: tokenHeader })
        .then((res) => {
          if (res.ok) window.location.reload();
          else if (res.status === 404) {
            clearInterval(retry);
            onMissing();
          } else if (res.status === 401) {
            // 서버가 다시 켜지며 접속 토큰이 바뀌었다 (브라우저로 열어 둔 창). 계속 두드리지 않고 다시 여는 법을 알린다.
            clearInterval(retry);
            window.alert('그루숲이 다시 시작되어 이 창의 연결이 끊겼습니다. 앱에서 열거나, 새로 안내된 주소로 다시 열어 주세요.');
          }
        })
        .catch(() => {});
    }, 3000);
  };
  return () => {
    source.close();
    clearInterval(retry);
  };
}
