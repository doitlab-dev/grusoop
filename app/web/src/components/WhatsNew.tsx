// 업데이트 뒤 처음 켤 때 한 번 보여 주는 '이번 버전 새 기능' 안내.
// 글보다 동작을 보여 주려고, 기능마다 2~3초짜리 짧은 장면을 CSS 애니메이션으로 되풀이한다 (GIF 파일 없이).
import { useState, type ReactElement } from 'react';
import { Dialog } from '@astryxdesign/core/Dialog';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';

// 이 버전의 안내. 버전을 올리며 새 기능 안내를 바꾸면 이 값도 바꾼다.
export const WHATS_NEW_VERSION = '0.4.3';

type Slide = { title: string; body: string; go?: { label: string; path: string }; scene: () => ReactElement };

const SLIDES: Slide[] = [
  {
    title: '함께 발굴하기가 단톡방처럼',
    body: '가벼운 것부터 무거운 것까지 뭐든 던져 보세요. AI들이 서로 주고받다가 방향이 갈리면 물어봅니다. 아무 때나 끼어들 수 있고, "정리해 줘"로 나온 아이디어를 모을 수 있어요.',
    go: { label: '이야기해 보기', path: 'ideation' },
    scene: SceneIdeaChat,
  },
  {
    title: '이미지 붙여넣기와 PDF 내보내기',
    body: '토론·리뷰·작업실에 파일과 이미지를 끌어다 놓거나 붙여 넣어 첨부합니다. 토론 결과와 리뷰 수정본은 PDF로 내보낼 수 있고, 기록 제목은 AI가 짧게 요약해 붙입니다.',
    scene: SceneAttach,
  },
  {
    title: '모델 버전과 AI별 사용량',
    body: 'Claude는 Opus·Sonnet·Haiku 5.5처럼 모델 버전을 직접 고를 수 있습니다. 설정 > 사용량에서 AI별 토큰과 예상 비용을 확인하세요.',
    scene: SceneUsage,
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

function SceneIdeaChat() {
  const lines: [string, string][] = [
    ['Claude', '방탈출 카페에서 팀 대결 어때요?'],
    ['Codex', 'Claude님, 저는 해물전골 놓고 노래 맞히기요!'],
    ['Claude', '그럼 2차는 볼링으로 이어 가도 좋겠어요.'],
  ];
  return (
    <div className="sc sc-ichat">
      {lines.map(([who, text], k) => (
        <div key={k} className="sc-bub" style={{ animationDelay: `${0.1 + k * 0.45}s` }}>
          <b>{who}</b> {text}
        </div>
      ))}
      <div className="sc-ask">
        <span>2차까지 길게</span>
        <span className="sc-ask-pick">일찍 끝내기</span>
      </div>
    </div>
  );
}

function SceneAttach() {
  return (
    <div className="sc sc-attach">
      <div className="sc-box">
        <span className="sc-thumb" />
        <span className="sc-thumb sc-thumb2" />
        <div className="sc-ai-line" />
      </div>
      <div className="sc-pdf">PDF로 내보내기</div>
      <div className="sc-title-chip">기록 제목 · 팀 회식 메뉴 고민</div>
    </div>
  );
}

function SceneUsage() {
  const rows: [string, string, string][] = [
    ['Claude · Opus 5.5', '84%', '12.4만 토큰'],
    ['Codex', '52%', '7.6만 토큰'],
    ['Claude · Haiku 5.5', '24%', '3.1만 토큰'],
  ];
  return (
    <div className="sc sc-usage">
      {rows.map(([name, w, n], k) => (
        <div key={name} className="sc-urow">
          <span className="sc-uname">{name}</span>
          <span className="sc-ubar">
            <i style={{ width: w, animationDelay: `${0.1 + k * 0.2}s` }} />
          </span>
          <span className="sc-unum">{n}</span>
        </div>
      ))}
    </div>
  );
}

