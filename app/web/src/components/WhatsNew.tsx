// 업데이트 뒤 처음 켤 때 한 번 보여 주는 '이번 버전 새 기능' 안내.
// 글보다 동작을 보여 주려고, 기능마다 2~3초짜리 짧은 장면을 CSS 애니메이션으로 되풀이한다 (GIF 파일 없이).
import { useState, type ReactElement } from 'react';
import { Dialog } from '@astryxdesign/core/Dialog';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';

// 이 버전의 안내. 버전을 올리며 새 기능 안내를 바꾸면 이 값도 바꾼다.
export const WHATS_NEW_VERSION = '0.4.4';

type Slide = { title: string; body: string; go?: { label: string; path: string }; scene: () => ReactElement };

const SLIDES: Slide[] = [
  {
    title: 'AI 조합 프리셋과 주제 다듬기',
    body: '자주 쓰는 AI·모델·관점 조합을 프리셋으로 저장해 토론·리뷰·발굴에서 한 번에 불러오세요. 주제가 막연하면 "주제 다듬기"를 누르세요. AI가 한두 가지를 되묻고 더 또렷한 주제로 바꿔 줍니다.',
    go: { label: '토론에서 써 보기', path: 'debate' },
    scene: ScenePreset,
  },
  {
    title: '리뷰 반영 확인',
    body: '수정본이 나오면 "반영 확인"을 누르세요. 같은 리뷰어들이 고른 의견이 실제로 반영됐는지 다시 보고 해결·일부 반영·미해결로 알려 줍니다.',
    scene: SceneRecheck,
  },
  {
    title: '프로젝트로 묶고 본문까지 검색',
    body: '흩어진 발굴·토론·리뷰 기록을 프로젝트로 묶고, 중요한 기록은 위에 고정하세요. 검색은 제목뿐 아니라 발언·의견 본문까지 찾고, 종류별로 걸러 볼 수 있습니다.',
    scene: SceneOrganize,
  },
  {
    title: '의사결정 로그',
    body: '끝난 토론의 추천안과 다음 할 일을 한 화면에 모았습니다. 실제로 어떻게 정했는지 확정·보류·폐기와 메모로 남겨 두세요.',
    go: { label: '의사결정 로그 열기', path: 'decisions' },
    scene: SceneDecisions,
  },
  {
    title: '이어 하기와 공유 링크 의견',
    body: '중단되거나 답을 기다리는 작업은 홈의 "이어 하기"에서 바로 이어 가세요. 링크로 공유한 기록에는 받은 사람이 로그인 없이 의견을 남길 수 있고, 공유 창에서 모아 봅니다.',
    scene: SceneComments,
  },
];

export function WhatsNew({ onClose, onGo }: { onClose: () => void; onGo: (path: string) => void }) {
  const [i, setI] = useState(0);
  const slide = SLIDES[i];
  const last = i === SLIDES.length - 1;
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
              Grusoop {WHATS_NEW_VERSION} 새 기능 · {i + 1}/{SLIDES.length}
            </Text>
            <Heading level={4}>{slide.title}</Heading>
            <Text color="secondary">{slide.body}</Text>
          </VStack>
          <HStack gap={2} align="center">
            <div className="wn-dots">
              {SLIDES.map((s, j) => (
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

function ScenePreset() {
  return (
    <SceneRows
      chips={['출시 전 검증팀', '임원 보고 리뷰팀']}
      rows={[
        { text: '요금제 바꿀까', sub: 'AI: 어떤 서비스의 요금제인가요?' },
        { text: '팀 구독 플랜을 사용량 기준으로 바꿀지 검토해 주세요', badge: '다듬은 주제', tone: 'ok' },
      ]}
    />
  );
}

function SceneRecheck() {
  return (
    <SceneRows
      rows={[
        { text: '본인 확인 절차가 없습니다', badge: '해결', tone: 'ok' },
        { text: '링크 유효 기간이 모호합니다', badge: '일부 반영', tone: 'warn' },
        { text: '재설정 후 알림이 빠졌습니다', badge: '미해결', tone: 'bad' },
      ]}
    />
  );
}

function SceneOrganize() {
  return (
    <SceneRows
      chips={['결제 개편 3', '온보딩 2', '전체']}
      rows={[
        { text: '📌 결제 정책서 리뷰' },
        { text: '구독 요금제 개편', sub: '발언 · …환불 수수료는 첫 달만 면제…' },
      ]}
    />
  );
}

function SceneDecisions() {
  return (
    <SceneRows
      rows={[
        { text: '3단계 요금제 + 연간 결제 20% 할인', sub: '12월 1일 · 구독 요금제 개편', badge: '확정', tone: 'ok' },
        { text: '가입 단계를 3단계로 줄이기', sub: 'Q1 데이터 보고 다시 결정', badge: '보류', tone: 'warn' },
      ]}
    />
  );
}

function SceneComments() {
  return (
    <SceneRows
      rows={[
        { text: '구독 요금제 개편', sub: '함께 생각하기 · 중단됨', badge: '이어서 하기', tone: 'plain' },
        { text: '김PM: 할인 폭은 재무팀 확인이 필요해요', sub: '공유 링크 의견' },
        { text: '익명: 결론 좋네요, 일정만 공유 부탁드려요', sub: '공유 링크 의견' },
      ]}
    />
  );
}

/* (지난 버전 장면은 지웠다. 필요하면 git 기록에서 꺼낸다) */
