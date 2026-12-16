// 업데이트 뒤 처음 켤 때 한 번 보여 주는 '이번 버전 새 기능' 안내.
// 글보다 동작을 보여 주려고, 기능마다 2~3초짜리 짧은 장면을 CSS 애니메이션으로 되풀이한다 (GIF 파일 없이).
import { useState, type ReactElement } from 'react';
import { Dialog } from '@astryxdesign/core/Dialog';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';

// 이 버전의 안내. 버전을 올리며 새 기능 안내를 바꾸면 이 값도 바꾼다.
export const WHATS_NEW_VERSION = '0.4.6';

type Slide = { title: string; body: string; go?: { label: string; path: string }; scene: () => ReactElement };

const SLIDES: Slide[] = [
  {
    title: '자료함과 기본 맥락',
    body: '서비스 소개·타깃·정책서를 자료함에 저장해 두면 토론·리뷰·발굴을 시작할 때 한 번에 붙일 수 있습니다. \'항상 붙이기\'를 켜면 처음부터 골라져 있습니다.',
    go: { label: '토론 시작 화면에서 보기', path: 'debate' },
    scene: SceneLibrary,
  },
  {
    title: '토론 결과를 바로 밖으로',
    body: '결론을 Slack·메일용 요약으로 복사하고, 결정·근거·반대 의견을 한 장짜리 원페이저(PDF·Word)로 내보냅니다. 다음 할 일은 체크하며 관리하고, 남은 일만 골라 Jira 티켓으로 만듭니다.',
    scene: SceneOutput,
  },
  {
    title: '예상 질문 Q&A',
    body: '보고하기 전에 대표·개발 리드·법무·재무·고객 지원 관점의 날카로운 질문과 답변 초안을 받아 보세요. 토론에서 정하지 않은 질문은 따로 표시됩니다. 토론 결과 활용 > 예상 질문.',
    scene: SceneQna,
  },
  {
    title: '미반영 사유와 공유 링크 암호',
    body: '리뷰에서 고르지 않은 의견에 반영하지 않은 이유를 적어 두면 의견 내보내기와 공유 링크에 같이 나갑니다. 공유 링크에는 열람 암호를 걸 수 있습니다.',
    scene: SceneSkip,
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

function SceneLibrary() {
  return (
    <SceneRows
      chips={['✓ 서비스 소개', '+ 환불 정책서', '+ 타깃 고객']}
      rows={[
        { text: '서비스 소개', sub: '토론·리뷰·발굴을 시작할 때 자동으로 붙습니다', badge: '항상', tone: 'ok' },
        { text: '환불 정책서', sub: '리뷰어가 문서를 이 정책과 대조합니다', badge: '한 번 클릭', tone: 'plain' },
      ]}
    />
  );
}

function SceneOutput() {
  return (
    <SceneRows
      rows={[
        { text: '요약 복사', sub: '추천안·근거·남은 할 일 5줄', badge: 'Slack', tone: 'plain' },
        { text: '원페이저', sub: '결정·근거·반대 의견·남은 질문', badge: 'PDF', tone: 'plain' },
        { text: '☑ 가격 실험 설계', sub: '남은 할 일만 Jira로', badge: 'PLAN-12', tone: 'ok' },
      ]}
    />
  );
}

function SceneQna() {
  return (
    <SceneRows
      rows={[
        { text: '회수 기간은 얼마나 걸리나요?', sub: '대표(CEO)', badge: '답변 초안', tone: 'ok' },
        { text: '기존 결제 모듈로 되나요?', sub: '개발 리드', badge: '답변 초안', tone: 'ok' },
        { text: '자동 갱신 고지는요?', sub: '법무·개인정보', badge: '더 정해야 함', tone: 'warn' },
      ]}
    />
  );
}

function SceneSkip() {
  return (
    <SceneRows
      rows={[
        { text: '요금표 예시를 추가하세요', sub: '미반영 사유 · 다음 버전에서 처리', badge: '미반영', tone: 'plain' },
        { text: '공유 링크', sub: '암호를 아는 사람만 볼 수 있습니다', badge: '🔒 암호', tone: 'ok' },
      ]}
    />
  );
}






/* (지난 버전 장면은 지웠다. 필요하면 git 기록에서 꺼낸다) */
