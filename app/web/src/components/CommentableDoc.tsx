// 수정본에서 글을 드래그해 고르면 그 부분에 코멘트를 달 수 있다 (Orca의 diff 줄 코멘트를 문서에 맞게)
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Text } from '@astryxdesign/core/Text';
import type { Comment } from '../api';
import { DiffView } from './Views';

interface Pending {
  quote: string;
  top: number;
  left: number;
}

export function CommentableDoc({
  original,
  revised,
  onAdd,
  isDisabled = false,
  extra,
}: {
  original: string;
  revised: string;
  onAdd: (c: Comment) => void;
  isDisabled?: boolean;
  extra?: ReactNode;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [writing, setWriting] = useState(false);
  const [note, setNote] = useState('');

  // 다른 곳을 누르거나 Esc를 누르면 닫는다
  useEffect(() => {
    if (!pending) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [pending]);

  function close() {
    setPending(null);
    setWriting(false);
    setNote('');
  }

  function onMouseUp() {
    if (isDisabled || writing) return;
    const sel = window.getSelection();
    const quote = sel?.toString().trim() ?? '';
    const box = wrap.current;
    if (!sel || !quote || !box || !sel.rangeCount || !box.contains(sel.anchorNode)) {
      setPending(null);
      return;
    }
    const r = sel.getRangeAt(0).getBoundingClientRect();
    const b = box.getBoundingClientRect();
    setPending({ quote: quote.slice(0, 1000), top: r.bottom - b.top + 6, left: Math.max(0, Math.min(r.left - b.left, b.width - 340)) });
  }

  function add() {
    if (!pending || !note.trim()) return;
    onAdd({ quote: pending.quote, note: note.trim() });
    window.getSelection()?.removeAllRanges();
    close();
  }

  return (
    <div ref={wrap} className="commentable" onMouseUp={onMouseUp}>
      <DiffView original={original} revised={revised} extra={extra} />
      {pending && (
        <div className="comment-pop" style={{ top: pending.top, left: pending.left }} onMouseUp={(e) => e.stopPropagation()}>
          {writing ? (
            <VStack gap={2}>
              <Text type="supporting" color="secondary" maxLines={2}>
                “{pending.quote}”
              </Text>
              <TextInput label="코멘트" isLabelHidden value={note} onChange={setNote} onEnter={add} placeholder="예: 이 문장은 원래대로 / 숫자는 비워 둬" width="100%" hasAutoFocus />
              <HStack gap={2} justify="end">
                <Button label="취소" variant="ghost" size="sm" onClick={close} />
                <Button label="코멘트 추가" variant="primary" size="sm" onClick={add} isDisabled={!note.trim()} />
              </HStack>
            </VStack>
          ) : (
            <Button label="이 부분에 코멘트" variant="primary" size="sm" onClick={() => setWriting(true)} />
          )}
        </div>
      )}
    </div>
  );
}
