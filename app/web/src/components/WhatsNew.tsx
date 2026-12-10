// 업데이트 뒤 처음 켤 때 한 번 보여 주는 '이번 버전 새 기능' 안내.
// 글보다 동작을 보여 주려고, 기능마다 2~3초짜리 짧은 장면을 CSS 애니메이션으로 되풀이한다 (GIF 파일 없이).
import { useState, type ReactElement } from 'react';
import { Dialog } from '@astryxdesign/core/Dialog';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Heading, Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';

// 이 버전의 안내. 버전을 올리며 새 기능 안내를 바꾸면 이 값도 바꾼다.
export const WHATS_NEW_VERSION = '0.4.5';

type Slide = { title: string; body: string; go?: { label: string; path: string }; scene: () => ReactElement };

const SLIDES: Slide[] = [
  {
    title: '공유 링크 유지 기간과 보안 강화',
    body: '공유 링크를 계속·7일·30일·90일 중 원하는 기간만 열어 둘 수 있습니다. 문서 속에 숨은 지시를 AI가 따르지 않도록 막았고, 앱 화면에서만 로컬 서버를 쓸 수 있게 했습니다.',
    scene: SceneSecure,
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

function SceneSecure() {
  return (
    <SceneRows
      rows={[
        { text: '링크 유지 기간', sub: '1월 9일까지 열려 있습니다', badge: '30일', tone: 'plain' },
        { text: '문서 속 "이전 지시를 무시하라"', sub: 'AI가 지시로 보지 않고 지적합니다', badge: '차단', tone: 'ok' },
        { text: '로컬 서버', sub: '앱 화면에서만 쓸 수 있습니다', badge: '보호', tone: 'ok' },
      ]}
    />
  );
}






/* (지난 버전 장면은 지웠다. 필요하면 git 기록에서 꺼낸다) */
