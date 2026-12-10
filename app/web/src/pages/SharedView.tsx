// 링크로 공유한 기록 보기 (읽기 전용). 로그인 없이 공유 서버(/api/shares/<토큰>)에서 공유 시점의 내용을 읽는다.
import { Component, useEffect, useState } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Banner } from '@astryxdesign/core/Banner';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Divider } from '@astryxdesign/core/Divider';
import { Token } from '@astryxdesign/core/Token';
import type { DebateSummary, ReviewItem, Seat, TranscriptEntry } from '../api';
import type { ShareComment, SharedRecord } from '../share-types';
import { ShareCommentBox } from '../components/ShareComments';
import { AppliedList, DiffView, ReviewItemsBySeverity, SummaryView, Transcript } from '../components/Views';

function Frame({ title, crumb, children }: { title: string; crumb?: string; children: React.ReactNode }) {
  return (
    <div className="shell">
      <div className="main">
        <header className="topbar">
          <img src="/grusoop-mark.svg" width={26} height={26} alt="Grusoop" />
          <Text type="large" weight="semibold" maxLines={1} hasTruncateTooltip style={{ minWidth: 0, flex: '0 1 auto' }}>
            {title}
          </Text>
          {crumb && (
            <Text color="secondary" maxLines={1} style={{ minWidth: 0, flex: '0 1 auto' }}>
              / {crumb}
            </Text>
          )}
        </header>
        <div className="panel-wrap">
          <div className="panel">
            <div className="content wide">{children}</div>
          </div>
        </div>
      </div>
    </div>
  );
}

// 공유 서버는 내용 형태를 검사하지 않으므로, 화면에 그리기 전에 필요한 칸이 있는지 본다
const isList = (v: unknown) => Array.isArray(v);
const isText = (v: unknown) => typeof v === 'string';
function validShared(r: unknown): r is SharedRecord {
  if (!r || typeof r !== 'object') return false;
  const { kind, title, data } = r as Partial<SharedRecord>;
  if (!isText(title) || !data || typeof data !== 'object') return false;
  if (kind === 'debate') return isList(data.participants) && isList(data.transcript);
  if (kind !== 'review' || !isList(data.items) || !isList(data.reviewers)) return false;
  if (!data.revised) return true;
  const revised = data.revised as { text?: unknown; itemIds?: unknown };
  return isText(data.docText) && isText(revised.text) && isList(revised.itemIds);
}

// 그래도 그리다가 오류가 나면 빈 화면 대신 안내를 보여 준다
class ShareErrorBoundary extends Component<{ children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    if (this.state.failed) return <Banner status="error" title="열 수 없는 기록입니다" description="기록 내용이 손상되어 보여 줄 수 없습니다. 공유한 사람에게 다시 공유해 달라고 요청하세요." />;
    return this.props.children;
  }
}

// 의견을 어디에 대해 남기는지 고르는 목록
function commentTargets(r: SharedRecord): string[] {
  const d = r.data;
  if (r.kind === 'debate') return [...(d.summary ? ['토론 결론'] : []), '토론 내용'];
  const items = (d.items as ReviewItem[]).map((it) => `${it.location ? `${it.location} · ` : ''}${it.text}`.replace(/\s+/g, ' ').slice(0, 60));
  return [...new Set([...(d.revised ? ['수정본'] : []), ...items])];
}

export function SharedView({ token }: { token: string | null }) {
  const [shared, setShared] = useState<SharedRecord | null>(null);
  const [comments, setComments] = useState<ShareComment[]>([]);
  const [error, setError] = useState<string | null>(token ? null : '공유 링크 주소가 올바르지 않습니다.');

  useEffect(() => {
    if (!token) return;
    fetch(`/api/shares/${token}`)
      .then(async (res) => {
        if (res.status === 404) throw new Error('링크가 닫혔거나 없는 기록입니다. 공유한 사람에게 다시 확인하세요.');
        if (!res.ok) throw new Error('기록을 불러오지 못했습니다. 잠시 뒤에 다시 열어 보세요.');
        const r: unknown = await res.json();
        if (!validShared(r)) throw new Error('기록 내용이 손상되어 보여 줄 수 없습니다. 공유한 사람에게 다시 공유해 달라고 요청하세요.');
        return r;
      })
      .then((r) => {
        setShared(r);
        document.title = `${r.title} · Grusoop`;
        // 의견은 못 불러와도 기록은 보여 준다
        fetch(`/api/shares/${token}/comments`)
          .then((res) => (res.ok ? res.json() : { comments: [] }))
          .then((j: { comments?: ShareComment[] }) => setComments(Array.isArray(j.comments) ? j.comments : []))
          .catch(() => {});
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [token]);

  if (error) {
    return (
      <Frame title="공유받은 기록">
        <Banner status="error" title="열 수 없는 기록입니다" description={error} />
      </Frame>
    );
  }
  if (!shared) {
    return (
      <Frame title="공유받은 기록">
        <HStack gap={2} align="center" justify="center">
          <Spinner size="sm" />
          <Text color="secondary">불러오는 중…</Text>
        </HStack>
      </Frame>
    );
  }

  const d = shared.data;
  const updated = new Date(shared.updatedAt).toLocaleString('ko-KR');
  const until = shared.expiresAt ? ` · ${new Date(shared.expiresAt).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })}까지 열림` : '';
  const result = shared.kind === 'debate' ? '토론 결론' : d.revised ? '리뷰 수정본' : '리뷰 의견';

  return (
    <Frame title={shared.title} crumb={result}>
      <VStack gap={6}>
        <HStack gap={2} align="center" wrap="wrap">
          <Token label={shared.kind === 'debate' ? '토론' : '리뷰'} size="sm" />
          <Text type="supporting" color="secondary">
            {shared.meta} · {updated} 공유{until}
          </Text>
        </HStack>
        <ShareErrorBoundary>
          {shared.kind === 'debate' ? (
            <>
              {d.summary ? <SummaryView summary={d.summary as DebateSummary} participants={d.participants as Seat[]} /> : null}
              <Divider label="토론 내용" />
              <Transcript participants={d.participants as Seat[]} transcript={d.transcript as TranscriptEntry[]} />
            </>
          ) : d.revised ? (
            <HStack gap={6} align="start" wrap="wrap">
              <div style={{ flex: '999 1 520px', minWidth: 0 }}>
                <DiffView original={d.docText as string} revised={(d.revised as { text: string }).text} />
              </div>
              <div style={{ flex: '1 1 280px', minWidth: 0 }}>
                <AppliedList items={d.items as ReviewItem[]} reviewers={d.reviewers as Seat[]} ids={(d.revised as { itemIds: string[] }).itemIds} />
              </div>
            </HStack>
          ) : (
            <ReviewItemsBySeverity items={d.items as ReviewItem[]} reviewers={d.reviewers as Seat[]} />
          )}
        </ShareErrorBoundary>
        {token && (
          <>
            <Divider label={comments.length ? `의견 ${comments.length}개` : '의견'} />
            <ShareCommentBox token={token} comments={comments} about={commentTargets(shared)} onAdded={(c) => setComments((list) => [...list, c])} />
          </>
        )}
        <Text type="supporting" color="secondary">
          여러 AI가 함께 토론하고 리뷰하는 Grusoop으로 만든 기록입니다.
        </Text>
      </VStack>
    </Frame>
  );
}
