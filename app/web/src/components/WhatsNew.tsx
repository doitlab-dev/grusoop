// 업데이트 뒤 처음 켤 때 한 번 보여 주는 '이번 버전 새 기능' 안내.
// 글보다 동작을 보여 주려고, 기능마다 2~3초짜리 짧은 장면을 CSS 애니메이션으로 되풀이한다 (GIF 파일 없이).
import { useState, type ReactElement } from 'react';
import { Dialog } from '@astryxdesign/core/Dialog';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';

// 이 버전의 안내. 버전을 올리며 새 기능 안내를 바꾸면 이 값도 바꾼다.
export const WHATS_NEW_VERSION = '0.4.0';

type Slide = { title: string; body: string; go?: { label: string; path: string }; scene: () => ReactElement };

const SLIDES: Slide[] = [
  {
    title: '리뷰 의견을 원본 형식 그대로 반영',
    body: '고른 의견이 작업실로 넘어가고, 원본 옆에 복사본(_reviewed)을 만들어 Claude·Codex가 Word·PPT·Excel 그대로 고칩니다. 원본은 건드리지 않습니다.',
    scene: SceneReview,
  },
  {
    title: '함께 발굴하기',
    body: '아이디어가 없어도 됩니다. 주제만 적으면 여러 AI가 서로의 답을 보지 않고 각자 아이디어를 냅니다. 고른 카드는 바로 토론으로 넘어갑니다.',
    go: { label: '아이디어 발굴하기', path: 'ideation' },
    scene: SceneIdeas,
  },
  {
    title: '관점과 페르소나를 따로',
    body: '무엇을 중심으로 볼지(관점)와 누구로서 볼지(페르소나)를 참가자마다 고릅니다. 토론을 이어갈 때 참가자를 바꾸거나 더할 수도 있습니다.',
    scene: ScenePersona,
  },
  {
    title: '새 작업실',
    body: '채팅과 터미널이 한 화면에서 이어집니다. 토론 결과도 작업실로 넘겨 바로 문서로 만들 수 있습니다.',
    go: { label: '작업실 열기', path: 'chat' },
    scene: SceneWorkspace,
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

function SceneReview() {
  return (
    <div className="sc sc-review">
      <div className="sc-file">
        <span className="sc-file-icon">DOCX</span>
        서비스기획서.docx
        <span className="sc-lock">원본 보호</span>
      </div>
      <div className="sc-arrow" />
      <div className="sc-file sc-copy">
        <span className="sc-file-icon">DOCX</span>
        서비스기획서_reviewed.docx
        <div className="sc-lines">
          <i />
          <i className="sc-edit" />
          <i />
          <i className="sc-edit sc-edit2" />
        </div>
      </div>
      <div className="sc-done">의견 8건 반영됨</div>
    </div>
  );
}

function SceneIdeas() {
  const cols = [
    ['QR 스탬프', '픽업 예약', '동네 패스'],
    ['두 번째 방문 쿠폰', '요일 예약', '카페 모임'],
    ['단골 랭킹', '원두 구독', '빈 시간 할인'],
  ];
  return (
    <div className="sc sc-ideas">
      {cols.map((col, c) => (
        <div key={c} className="sc-col">
          <div className="sc-ai">{['Claude', 'Codex', 'Gemini'][c]}</div>
          {col.map((t, r) => (
            <div key={t} className={`sc-card${c === 0 && r === 0 ? ' sc-pick' : ''}`} style={{ animationDelay: `${0.15 + r * 0.25 + c * 0.1}s` }}>
              {t}
            </div>
          ))}
        </div>
      ))}
      <div className="sc-cta">토론하기 →</div>
    </div>
  );
}

function ScenePersona() {
  return (
    <div className="sc sc-persona">
      {['Claude', 'Codex'].map((ai, k) => (
        <div key={ai} className="sc-row">
          <span className="sc-chip">{ai}</span>
          <span className="sc-select sc-roll">
            <span className={k ? 'sc-roll-b' : 'sc-roll-a'}>
              <em>CEO</em>
              <em>프로덕트 매니저</em>
              <em>보안 전문가</em>
            </span>
          </span>
          <span className="sc-select">{k ? '사용자 관점' : '사업 관점'}</span>
        </div>
      ))}
      <div className="sc-row sc-new">
        <span className="sc-chip">+ 참가자</span>
        <span className="sc-select">비판적 검토자</span>
      </div>
    </div>
  );
}

function SceneWorkspace() {
  return (
    <div className="sc sc-ws">
      <div className="sc-pill">Claude · Opus</div>
      <div className="sc-toggle">
        <span className="sc-t-chat" />
        <span className="sc-t-term" />
      </div>
      <div className="sc-chat">
        <div className="sc-me">결론대로 정책서 초안 써줘</div>
        <div className="sc-ai-line" />
        <div className="sc-ai-line short" />
      </div>
      <div className="sc-term">
        <div>&gt; 표에 재시도 횟수 칸도 넣어 줘</div>
        <div className="sc-ok">● Update(정책서.md)</div>
      </div>
      <div className="sc-input" />
    </div>
  );
}
