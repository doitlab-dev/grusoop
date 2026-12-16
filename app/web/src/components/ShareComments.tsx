// 공유 링크 의견: 링크를 받은 사람은 로그인 없이 남기고(공유 보기 화면), 공유한 사람은 앱의 공유 창에서 보고 지운다.
import { useState } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Banner } from '@astryxdesign/core/Banner';
import { Token } from '@astryxdesign/core/Token';
import { TrashIcon } from '@heroicons/react/24/outline';
import type { ShareComment } from '../share-types';

export const COMMENT_MAX = 1000;
const NAME_KEY = 'grusoop.share.name';

const when = (at: string) => new Date(at).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

export function CommentList({ comments, onDelete }: { comments: ShareComment[]; onDelete?: (c: ShareComment) => void }) {
  if (!comments.length) return null;
  return (
    <VStack gap={3}>
      {comments.map((c) => (
        <div key={c.id} className="share-comment">
          <HStack gap={2} align="center" wrap="wrap">
            <Text weight="semibold" size="sm">
              {c.name}
            </Text>
            {c.about && <Token label={c.about} size="sm" />}
            <Text type="supporting" color="secondary">
              {when(c.at)}
            </Text>
            <span style={{ flexGrow: 1 }} />
            {onDelete && (
              <IconButton label="의견 지우기" variant="ghost" size="sm" icon={<TrashIcon width={14} height={14} />} onClick={() => onDelete(c)} />
            )}
          </HStack>
          {/* 익명 의견이라 링크는 누를 수 없는 글자로만 보여 준다 (자동 링크로 바꾸지 않는다) */}
          <Text style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{c.text}</Text>
        </div>
      ))}
    </VStack>
  );
}

function savedName() {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

// 공유 보기 화면: 의견 목록 + 남기기. about: 어디에 대한 의견인지 고르는 목록 (첫 항목은 '전체')
export function ShareCommentBox({
  token,
  password = null,
  comments,
  onAdded,
  about,
}: {
  token: string;
  // 열람 암호가 걸린 기록이면 의견을 남길 때도 보낸다
  password?: string | null;
  comments: ShareComment[];
  onAdded: (c: ShareComment) => void;
  about: string[];
}) {
  const [name, setName] = useState(savedName);
  const [text, setText] = useState('');
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/shares/${token}/comments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(password ? { 'X-Share-Password': encodeURIComponent(password) } : {}) },
        body: JSON.stringify({ name: name.trim(), text: text.trim(), about: target || null }),
      });
      const data = (await res.json().catch(() => ({}))) as { comment?: ShareComment; error?: string };
      if (!res.ok || !data.comment) throw new Error(data.error ?? '의견을 남기지 못했습니다. 잠시 뒤에 다시 해 보세요.');
      onAdded(data.comment);
      setText('');
      try {
        localStorage.setItem(NAME_KEY, name.trim());
      } catch {
        /* 이름 기억은 편의 기능이라 실패해도 괜찮다 */
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <VStack gap={4}>
      <CommentList comments={comments} />
      <VStack gap={2} className="share-comment-form">
        <TextArea
          label="의견 남기기"
          value={text}
          onChange={(v) => setText(v.slice(0, COMMENT_MAX))}
          rows={3}
          placeholder="공유한 사람에게 의견을 남겨 보세요. 로그인 없이 남길 수 있고, 이 링크를 보는 사람 모두에게 보입니다."
        />
        <HStack gap={2} align="end" wrap="wrap">
          <TextInput label="이름" isOptional value={name} onChange={(v) => setName(v.slice(0, 30))} placeholder="익명" size="sm" width={160} />
          {about.length > 0 && (
            <Selector
              label="어디에 대한 의견인가요"
              size="sm"
              width={240}
              value={target || '__all'}
              onChange={(v) => setTarget(v === '__all' ? '' : v)}
              options={[{ value: '__all', label: '전체' }, ...about.map((a) => ({ value: a, label: a }))]}
            />
          )}
          <span style={{ flexGrow: 1 }} />
          <Text type="supporting" color="secondary">
            {text.length}/{COMMENT_MAX}
          </Text>
          <Button label={busy ? '남기는 중…' : '의견 남기기'} variant="primary" size="sm" isDisabled={!text.trim() || busy} clickAction={send} />
        </HStack>
        {error && <Banner status="error" title="의견을 남기지 못했습니다" description={error} />}
      </VStack>
    </VStack>
  );
}
