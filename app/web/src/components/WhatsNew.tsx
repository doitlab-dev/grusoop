// 업데이트 뒤 처음 켤 때 한 번 보여 주는 '이번 버전 새 기능' 안내.
// 글보다 동작을 보여 주려고, 기능마다 2~3초짜리 짧은 장면을 CSS 애니메이션으로 되풀이한다 (GIF 파일 없이).
import { useState, type ReactElement } from 'react';
import { Dialog } from '@astryxdesign/core/Dialog';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { THEMES } from '../themes';
import { ThemePreview } from './ThemePanel';

// 이 버전의 안내. 버전을 올리며 새 기능 안내를 바꾸면 이 값도 바꾼다.
export const WHATS_NEW_VERSION = '2.0.0';

type Slide = { title: string; body: string; go?: { label: string; path: string }; scene: () => ReactElement };

const NEW_SLIDES: Slide[] = [
  {
    title: '새 얼굴로 인사드려요',
    body: '나무 캐릭터와 함께 로고와 앱 아이콘이 바뀌었습니다. 화면도 새 로고에 맞춰 다듬었습니다.',
    scene: SceneBrand,
  },
  {
    title: '밝게, 어둡게, 마음에 드는 색으로',
    body: '차콜 다크 모드가 생겼습니다. 그 밖에도 열 가지 테마를 고를 수 있고, 작업실 터미널의 색도 함께 바뀝니다. 컴퓨터의 밝기 설정을 따라가게 할 수도 있습니다.',
    go: { label: '테마 고르기', path: 'settings/theme' },
    scene: SceneThemes,
  },
  {
    title: '끌어서 넓히고, 접어서 집중하기',
    body: '토론·발굴·작업실·검토의 오른쪽 칸과 왼쪽 메뉴를 끌어서 넓힐 수 있습니다. 검토 화면에서는 문서와 의견을 나란히 놓고 문장과 의견 사이를 바로 오갑니다.',
    go: { label: '함께 검토하기', path: 'review' },
    scene: ScenePanes,
  },
];

// 0.5.1 안내: 0.5.1을 건너뛰고 온 사람에게만 이어서 보여 준다
const SLIDES_051: Slide[] = [
  {
    title: '업무 도구 연결이 쉬워졌습니다',
    body: 'Confluence·Jira·Notion마다 무엇을 할 수 있는지와 연결 상태를 보여 주고, 토큰 만드는 순서를 안내합니다. 새 주소로 바뀐 노션 링크를 가져오지 못하던 문제도 고쳤습니다.',
    go: { label: '업무 도구 연동', path: 'settings/integrations' },
    scene: SceneTools,
  },
];

// 0.5.0 안내: 0.5.0을 건너뛰고 온 사람에게만 이어서 보여 준다
const SLIDES_050: Slide[] = [
  {
    title: '적고 바로 시작하는 새 화면',
    body: '홈에서 하고 싶은 말을 적고 방식을 고르면 바로 시작합니다. 리뷰 의견은 문서 옆 여백에 달리고, 의견이 가리키는 문장이 색으로 표시됩니다.',
    go: { label: '홈에서 보기', path: '' },
    scene: SceneHome,
  },
  {
    title: '아이디어를 여러 개 골라 담기',
    body: '함께 발굴하기에서 나온 아이디어를 여러 개 골라 토론으로 넘기거나 문서로 내보낼 수 있습니다. 고르지 않고 내보내면 전부 담깁니다.',
    go: { label: '함께 발굴하기', path: 'ideation' },
    scene: SceneIdeas,
  },
  {
    title: '고친 파일 확인',
    body: 'Word 등에서 직접 고친 파일을 리뷰에 올리면, 의견을 낸 AI가 하나씩 해결됐는지 다시 봅니다. 원본과 달라진 곳도 표시됩니다.',
    go: { label: '함께 검토하기', path: 'review' },
    scene: SceneRecheck,
  },
  {
    title: '지난 결정과 엇갈린 의견',
    body: '의사결정 로그에서 정한 것을 골라 새 토론·리뷰와 대조합니다. 리뷰 의견끼리 부딪치면 나란히 놓고 한쪽, 둘 다, 짧은 토론 중에서 정합니다.',
    go: { label: '의사결정 로그 보기', path: 'decisions' },
    scene: SceneConflict,
  },
  {
    title: '모의실험으로 모호한 문장 찾기',
    body: '있을 법한 상황을 AI마다 따로 문서만 보고 판정하게 합니다. 답이 갈리거나 문서에 답이 없는 곳을 고칠 의견으로 넘기세요. 리뷰 화면 위쪽의 모의실험.',
    scene: SceneSimulation,
  },
  {
    title: '새 모델과 CLI를 바로바로',
    body: 'Claude 새 모델이 나오면 목록에 바로 보이고, \'항상 최신\'을 고르면 저절로 따라갑니다. AI CLI의 로그인과 업데이트도 이제 앱 안에서 합니다.',
    go: { label: 'AI 에이전트 설정', path: 'settings/agents' },
    scene: SceneCli,
  },
];

export function WhatsNew({ seen, onClose, onGo }: { seen?: string; onClose: () => void; onGo: (path: string) => void }) {
  const [i, setI] = useState(0);
  // 창이 떠 있는 동안에는 장수가 바뀌지 않게 처음 값으로 정한다
  const [slides] = useState(() => (seen === '0.5.1' ? NEW_SLIDES : [...NEW_SLIDES, ...SLIDES_051, ...(seen === '0.5.0' ? [] : SLIDES_050)]));
  const slide = slides[i];
  const last = i === slides.length - 1;
  const Scene = slide.scene;
  return (
    <Dialog isOpen onOpenChange={(o) => !o && onClose()} width={560} padding={0}>
      <div className="wn">
        <div className="wn-stage" aria-hidden="true">
          {/* key로 장면을 새로 그려 처음부터 재생한다 */}
          <Scene key={i} />
        </div>
        <div className="wn-body">
          <VStack gap={2}>
            <Text type="supporting" color="secondary">
              Grusoop {WHATS_NEW_VERSION} 새 기능 · {i + 1}/{slides.length}
            </Text>
            <Heading level={4}>{slide.title}</Heading>
            <Text color="secondary">{slide.body}</Text>
          </VStack>
          <HStack gap={2} align="center">
            <div className="wn-dots">
              {slides.map((s, j) => (
                <button key={s.title} type="button" aria-label={`${j + 1}번째 새 기능`} aria-current={i === j} onClick={() => setI(j)} />
              ))}
            </div>
            <span style={{ flexGrow: 1 }} />
            {slide.go && <Button label={slide.go.label} variant="ghost" size="sm" onClick={() => onGo(slide.go!.path)} />}
            {i > 0 && <Button label="이전" variant="secondary" size="sm" onClick={() => setI(i - 1)} />}
            <Button label={last ? '시작하기' : '다음'} variant="primary" size="sm" onClick={() => (last ? onClose() : setI(i + 1))} />
          </HStack>
        </div>
      </div>
    </Dialog>
  );
}

/* ── 장면들: 3초마다 되풀이 ── */

type Row = { text: string; sub?: string; badge?: string; tone?: 'ok' | 'warn' | 'bad' | 'plain' };

// 카드가 한 줄씩 나타나는 장면 (위에 칩 줄을 둘 수 있다)
function SceneRows({ chips, rows }: { chips?: string[]; rows: Row[] }) {
  return (
    <div className="sc sc-list">
      {chips && (
        <div className="sc-chips">
          {chips.map((c, k) => (
            <span key={c} className={k === 0 ? 'on' : undefined}>
              {c}
            </span>
          ))}
        </div>
      )}
      {rows.map((r, k) => (
        <div key={r.text} className="sc-li" style={{ animationDelay: `${0.1 + k * 0.4}s` }}>
          <span className="sc-li-text">
            {r.text}
            {r.sub && <small>{r.sub}</small>}
          </span>
          {r.badge && <span className={`sc-badge ${r.tone ?? 'plain'}`}>{r.badge}</span>}
        </div>
      ))}
    </div>
  );
}

function SceneBrand() {
  return (
    <div className="sc sc-brand">
      <img className="brand-mark" src="/grusoop-char.png" width={104} height={104} alt="" />
      <span className="side-brand">
        <span className="side-wordmark" />
      </span>
    </div>
  );
}

function SceneThemes() {
  return (
    <div className="sc sc-themes">
      {['white', 'charcoal', 'forest', 'solarized-light', 'rose-pine-dawn', 'tokyo-night'].map((id, k) => (
        <span key={id} className="sc-theme" style={{ animationDelay: `${0.1 + k * 0.2}s` }}>
          <ThemePreview c={THEMES.find((t) => t.id === id)!.c} />
        </span>
      ))}
    </div>
  );
}

function ScenePanes() {
  return (
    <SceneRows
      chips={['문서', '리뷰 의견']}
      rows={[
        { text: '환불은 고객센터에서 처리한다', sub: '3.2 결제 · 문서에서 색칠된 문장', badge: '의견 1개', tone: 'warn' },
        { text: '환불 가능 기간을 적어 주세요', sub: '누르면 문서의 그 문장으로 갑니다', badge: '본문에서 보기', tone: 'plain' },
      ]}
    />
  );
}

function SceneTools() {
  return (
    <SceneRows
      rows={[
        { text: 'Confluence', sub: '페이지로 가져오고 내보내기', badge: '연결됨', tone: 'ok' },
        { text: 'Jira', sub: '토론의 다음 할 일을 티켓으로', badge: '연결됨', tone: 'ok' },
        { text: 'Notion', sub: '쓸 페이지에 연결을 추가하세요', badge: '페이지 연결 필요', tone: 'warn' },
      ]}
    />
  );
}

function SceneHome() {
  return (
    <SceneRows
      chips={['함께 검토하기', '함께 생각하기', '함께 발굴하기', '작업실']}
      rows={[
        { text: '환불은 7일 안에 신청할 수 있다', sub: '3.2 환불 · 문서에서 표시된 문장', badge: '의견 2개', tone: 'warn' },
        { text: '7일을 세기 시작하는 날을 적어 주세요', sub: '문서 옆 여백에 달린 의견', badge: '반영', tone: 'ok' },
      ]}
    />
  );
}

function SceneIdeas() {
  return (
    <SceneRows
      rows={[
        { text: '☑ 단골 스탬프', sub: '열 번째 방문에 음료 한 잔', badge: '고름', tone: 'ok' },
        { text: '☐ 비 오는 날 할인', sub: '날씨에 맞춘 쿠폰', badge: '남겨 둠', tone: 'plain' },
        { text: '☑ 원두 구독', sub: '매달 새 원두를 집으로', badge: '고름', tone: 'ok' },
      ]}
    />
  );
}

function SceneRecheck() {
  return (
    <SceneRows
      chips={['고친 파일 확인']}
      rows={[
        { text: '환불 기준일을 적어 주세요', sub: '3.2에 결제일 기준이라고 적혔습니다', badge: '해결', tone: 'ok' },
        { text: '예외 상황이 빠졌습니다', sub: '해외 결제는 아직 없습니다', badge: '미해결', tone: 'warn' },
      ]}
    />
  );
}

function SceneConflict() {
  return (
    <SceneRows
      rows={[
        { text: '자동 갱신은 하지 않는다', sub: '지난 결정 · 새 문서와 대조', badge: '확정', tone: 'ok' },
        { text: '가입 단계를 줄이자', sub: '얻는 것 · 이탈이 줄어듭니다', badge: '이쪽만 반영', tone: 'plain' },
        { text: '본인 확인을 더하자', sub: '얻는 것 · 도용을 막습니다', badge: '짧은 토론', tone: 'warn' },
      ]}
    />
  );
}

function SceneSimulation() {
  return (
    <SceneRows
      rows={[
        { text: '결제 8일째에 환불을 요청하면?', sub: 'AI 셋 모두 안 된다고 답함', badge: '답이 같음', tone: 'ok' },
        { text: '7일째 밤 12시 직전이면?', sub: '된다 2 · 안 된다 1', badge: '답이 갈림', tone: 'bad' },
        { text: '선물 받은 이용권이면?', sub: '근거가 될 문장이 없음', badge: '문서에 답이 없음', tone: 'warn' },
      ]}
    />
  );
}

function SceneCli() {
  return (
    <SceneRows
      rows={[
        { text: 'Claude Code', sub: '새 버전이 나왔습니다', badge: '업데이트', tone: 'warn' },
        { text: 'Codex', sub: 'AI가 쉬는 동안 업데이트했습니다', badge: '최신', tone: 'ok' },
        { text: 'Opus (항상 최신)', sub: '새 모델이 나오면 저절로 바뀝니다', badge: '모델', tone: 'plain' },
      ]}
    />
  );
}

/* (지난 버전 장면은 지웠다. 필요하면 git 기록에서 꺼낸다) */
