// 끌어서 넓히고 접는 칸. 크기와 접힘은 칸마다(id) 이 PC에 기억한다.
import { useEffect, useRef, type ReactNode, type RefObject } from 'react';
import { ResizeHandle, useResizable } from '@astryxdesign/core/Resizable';
import { ChevronDoubleDownIcon, ChevronDoubleLeftIcon, ChevronDoubleRightIcon, ChevronDoubleUpIcon } from '@heroicons/react/24/outline';

// 오른쪽 칸. 가운데 내용(.split-main) 바로 뒤에 둔다.
// 접어도 내용은 그대로 두고 숨기기만 한다 (쓰던 글과 스크롤 자리가 사라지지 않게)
// foldable={false}: 화면에 여닫는 버튼이 따로 있는 칸(작업실 문서) · expandRef: 화면 쪽에서 접힌 칸을 펼칠 때
export function SidePane({ id, label, size = 380, foldable = true, expandRef, children }: { id: string; label: string; size?: number; foldable?: boolean; expandRef?: RefObject<(() => void) | null>; children: ReactNode }) {
  const pane = useResizable({ defaultSize: size, minSize: 280, maxSize: 720, collapsible: foldable, autoSaveId: `grusoop.pane.${id}` });
  const folded = foldable && pane.isCollapsed;
  const foldButton = useRef<HTMLButtonElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const pressed = useRef(false);
  const { expand } = pane;
  // 접혀 있는 동안에도 접기 전 폭을 지켜 줄바꿈과 스크롤 자리가 바뀌지 않게 한다
  const lastSize = useRef(size);
  if (!folded && pane.size) lastSize.current = pane.size;

  useEffect(() => {
    if (!expandRef) return;
    expandRef.current = () => folded && expand();
    return () => {
      expandRef.current = null;
    };
  }, [expandRef, expand, folded]);

  // 버튼으로 접고 펴면 누른 버튼이 사라지므로, 대신 나타난 버튼으로 초점을 옮긴다
  useEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    (folded ? openButton : foldButton).current?.focus();
  }, [folded]);
  const press = (action: () => void) => () => {
    pressed.current = true;
    action();
  };

  return (
    <>
      <ResizeHandle direction="horizontal" hasDivider isReversed isAlwaysVisible={false} resizable={pane.props} label={`${label} 칸 크기 조절`} />
      {folded && (
        <button ref={openButton} type="button" className="pane-open" onClick={press(pane.expand)} aria-label={`${label} 칸 펼치기`} title={`${label} 칸 펼치기`}>
          <ChevronDoubleLeftIcon width={16} height={16} aria-hidden="true" />
          <span>{label}</span>
        </button>
      )}
      <div className={folded ? 'pane folded' : 'pane'} style={folded ? { width: lastSize.current } : { flexBasis: pane.size }}>
        {foldable && (
          <button ref={foldButton} type="button" className="pane-fold" onClick={press(pane.collapse)} aria-label={`${label} 칸 접기`} title={`${label} 칸 접기`}>
            <ChevronDoubleRightIcon width={16} height={16} aria-hidden="true" />
          </button>
        )}
        {children}
      </div>
    </>
  );
}

// 가운데 내용 아래의 칸. 접으면 제목 줄만 남는다.
export function BottomPane({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  const pane = useResizable({ defaultSize: 280, minSize: 120, maxSize: 560, direction: 'vertical', collapsible: true, autoSaveId: `grusoop.pane.${id}` });
  const Arrow = pane.isCollapsed ? ChevronDoubleUpIcon : ChevronDoubleDownIcon;
  return (
    <>
      <ResizeHandle direction="vertical" hasDivider isReversed isAlwaysVisible={false} resizable={pane.props} label={`${title} 칸 크기 조절`} />
      <section className="pane-bottom" aria-label={title} style={{ flexBasis: pane.isCollapsed ? 'auto' : pane.size }}>
        <h2>
        <button type="button" className="pane-title" aria-expanded={!pane.isCollapsed} onClick={pane.isCollapsed ? pane.expand : pane.collapse}>
          {title}
          <Arrow width={16} height={16} aria-hidden="true" />
        </button>
        </h2>
        <div className="pane-scroll" hidden={pane.isCollapsed}>
          {children}
        </div>
      </section>
    </>
  );
}
