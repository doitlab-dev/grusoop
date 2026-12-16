// 세션 공유 대화상자: 나만 / 링크가 있는 모든 사용자, 링크 복사. 로그인 없이 링크를 받은 사람은 브라우저에서 결과만 본다.
import { useEffect, useState } from 'react';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { TextInput } from '@astryxdesign/core/TextInput';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
import { Banner } from '@astryxdesign/core/Banner';
import { Divider } from '@astryxdesign/core/Divider';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Selector } from '@astryxdesign/core/Selector';
import { LinkIcon, LockClosedIcon } from '@heroicons/react/24/outline';
import { api } from '../api';
import type { ShareAccess, ShareComment, ShareExpiryDays, ShareKind, ShareStatus } from '../share-types';
import { CommentList } from './ShareComments';

export interface ShareSource {
  localId: string;
  kind: ShareKind;
  title: string;
  meta: string;
  data: Record<string, unknown>;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

// 링크를 열면 공유 서버에 올라가는 내용 (켜기 전에 알 수 있게)
const INCLUDED: Record<ShareKind, string> = {
  debate: '토론 주제, 모든 발언 전문, 결론',
  review: '검토한 문서 전문, 리뷰 의견, 수정본, 반영하지 않은 의견의 사유',
};

const EXPIRY_OPTIONS = [
  { value: 'none', label: '계속 (닫을 때까지)' },
  { value: '7', label: '7일' },
  { value: '30', label: '30일' },
  { value: '90', label: '90일' },
];

const untilText = (iso: string) => `${new Date(iso).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })}까지 열려 있습니다`;

export function ShareDialog({ isOpen, onOpenChange, source }: { isOpen: boolean; onOpenChange: (open: boolean) => void; source: ShareSource }) {
  const [status, setStatus] = useState<ShareStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [comments, setComments] = useState<ShareComment[] | null>(null);
  const [commentError, setCommentError] = useState<string | null>(null);
  // 암호 입력 중이면 입력값 (null이면 입력칸을 닫아 둔다)
  const [pwDraft, setPwDraft] = useState<string | null>(null);
  const snapshot = { kind: source.kind, title: source.title, meta: source.meta, data: source.data };

  // 열 때마다 공유 상태를 읽고, 링크가 열려 있으면 지금까지의 내용으로 바꿔 올린다
  useEffect(() => {
    if (!isOpen) return;
    let gone = false;
    setStatus(null);
    setBusy(false);
    setError(null);
    setCopied(false);
    setComments(null);
    setCommentError(null);
    setPwDraft(null);
    api
      .shareStatus(source.localId)
      .then((s) => {
        if (gone) return;
        setStatus(s);
        if (s.access !== 'link') return;
        // 링크를 받은 사람이 남긴 의견 (못 불러와도 공유 설정은 그대로 쓸 수 있다)
        api
          .shareComments(source.localId)
          .then((list) => !gone && setComments(list))
          .catch((e) => !gone && setCommentError(errorText(e)));
        // 내용 올리기가 실패해도 링크는 그대로 열려 있으니, 상태는 그대로 두고 오류만 알린다
        // 올리는 동안은 다른 설정을 못 바꾸게 막는다 (늦게 끝난 자동 올리기가 사용자가 바꾼 상태를 덮지 않게)
        setBusy(true);
        return api
          .setShare(source.localId, 'link', snapshot)
          .then((next) => !gone && setStatus(next))
          .catch((e) => {
            if (gone) return;
            setError(`최신 내용으로 바꾸지 못했습니다. ${errorText(e)}`);
            // 잠금이 풀려 링크를 닫은 경우 등, 실제 상태를 다시 읽어 보여 준다
            api.shareStatus(source.localId).then((s2) => !gone && setStatus(s2)).catch(() => {});
          })
          .finally(() => !gone && setBusy(false));
      })
      .catch((e) => {
        if (gone) return;
        setError(errorText(e));
        setStatus({ access: 'private', link: null, updatedAt: null, expiresAt: null });
      });
    return () => {
      gone = true;
    };
  }, [isOpen, source.localId]); // eslint-disable-line react-hooks/exhaustive-deps

  async function changeAccess(value: string) {
    const access = value as ShareAccess;
    setBusy(true);
    setError(null);
    setCopied(false);
    try {
      const next = await api.setShare(source.localId, access, access === 'link' ? snapshot : undefined);
      setStatus(next);
      // 링크를 닫으면 남긴 의견도 공유 서버에서 지워진다
      if (next.access !== 'link') setComments(null);
      else api.shareComments(source.localId).then(setComments).catch(() => setComments([]));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  // 유지 기간을 바꾸면 그 기간으로 다시 올린다 (오늘부터 셈)
  async function changeExpiry(value: string) {
    // 지금 만료일 항목('custom')을 다시 고른 것은 바꾸지 않는다 (그대로 보내면 NaN → null이 되어 무기한으로 바뀐다)
    if (value === 'custom') return;
    const days = value === 'none' ? null : Number(value);
    if (days !== null && !Number.isFinite(days)) return;
    setBusy(true);
    setError(null);
    try {
      setStatus(await api.setShare(source.localId, 'link', snapshot, days as ShareExpiryDays));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  // 열람 암호 걸기·바꾸기(글자)·해제(null)
  async function changePassword(password: string | null) {
    setBusy(true);
    setError(null);
    try {
      const wasOpen = status?.access === 'link';
      const next = await api.setShare(source.localId, 'link', snapshot, undefined, password);
      setStatus(next);
      setPwDraft(null);
      // 닫힌 링크를 암호와 함께 처음 연 경우 의견 목록도 읽는다
      if (!wasOpen) api.shareComments(source.localId).then(setComments).catch(() => setComments([]));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  async function removeComment(c: ShareComment) {
    setCommentError(null);
    try {
      setComments(await api.deleteShareComment(source.localId, c.id));
    } catch (e) {
      setCommentError(errorText(e));
    }
  }

  async function copyLink() {
    if (!status?.link) return;
    await navigator.clipboard.writeText(status.link);
    setCopied(true);
  }

  const open = status?.access === 'link';
  return (
    <Dialog isOpen={isOpen} onOpenChange={onOpenChange} width={460}>
      <DialogHeader title={source.title} onOpenChange={onOpenChange} />
      {!status ? (
        <HStack gap={2} align="center" paddingBlock={6} justify="center">
          <Spinner size="sm" />
          <Text color="secondary">공유 상태 확인 중…</Text>
        </HStack>
      ) : (
        // 창이 낮거나 의견이 많으면 내용이 창 밖으로 넘친다 → 본문만 스크롤 (제목줄은 고정)
        <div className="share-dialog-body">
        <VStack gap={4} paddingBlockStart={2}>
          <RadioList label="일반 액세스" value={status.access} onChange={changeAccess} isDisabled={busy}>
            <RadioListItem value="private" label="나만" description="이 PC의 Grusoop에서만 볼 수 있습니다." />
            <RadioListItem value="link" label="링크가 있는 모든 사용자" description="링크가 있는 사람은 로그인 없이 볼 수 있지만 편집할 수는 없습니다." />
          </RadioList>
          <Text type="supporting" color="secondary">
            링크를 열면 공유 서버에 올라가는 내용: {INCLUDED[source.kind]}. 개인정보나 외부 고객 자료가 들어 있지 않은지 확인하세요.
          </Text>
          {open && (
            <HStack gap={3} align="end" wrap="wrap">
              <Selector
                label="링크 유지 기간"
                size="sm"
                width={200}
                value={status.expiresAt ? 'custom' : 'none'}
                onChange={changeExpiry}
                isDisabled={busy}
                options={status.expiresAt ? [{ value: 'custom', label: untilText(status.expiresAt).replace(' 열려 있습니다', '') }, ...EXPIRY_OPTIONS] : EXPIRY_OPTIONS}
              />
              <Text type="supporting" color="secondary">
                {status.expiresAt ? `${untilText(status.expiresAt)}. 지나면 링크와 의견이 지워집니다.` : '닫기 전까지 계속 열려 있습니다.'} 공유한 뒤에 바뀐 내용은 이 창을 다시 열면 반영됩니다.
              </Text>
            </HStack>
          )}
          {!open && pwDraft === null && (
            <HStack gap={2} align="center" wrap="wrap">
              <Text type="supporting" color="secondary">
                암호를 아는 사람만 보게 하려면 링크를 열기 전에 암호를 정하세요.
              </Text>
              <span style={{ flexGrow: 1 }} />
              <Button label="암호 걸고 링크 열기" variant="secondary" size="sm" isDisabled={busy} onClick={() => setPwDraft('')} />
            </HStack>
          )}
          {(open || pwDraft !== null) && (
            <VStack gap={1.5}>
              {pwDraft === null ? (
                <HStack gap={2} align="center" wrap="wrap">
                  <Text type="supporting" weight="semibold">
                    열람 암호
                  </Text>
                  <Text type="supporting" color="secondary">
                    {status.locked ? '걸려 있음 · 암호를 아는 사람만 볼 수 있습니다' : '없음 · 링크만 있으면 볼 수 있습니다'}
                  </Text>
                  <span style={{ flexGrow: 1 }} />
                  <Button label={status.locked ? '암호 바꾸기' : '암호 걸기'} variant="secondary" size="sm" isDisabled={busy} onClick={() => setPwDraft('')} />
                  {status.locked && <Button label="해제" variant="ghost" size="sm" isDisabled={busy} clickAction={() => changePassword(null)} />}
                </HStack>
              ) : (
                <HStack gap={2} align="end">
                  <TextInput
                    label="열람 암호 (4~64자)"
                    type="password"
                    size="sm"
                    value={pwDraft}
                    onChange={setPwDraft}
                    onEnter={() => !busy && pwDraft.length >= 4 && pwDraft.length <= 64 && changePassword(pwDraft)}
                    width="100%"
                    hasAutoFocus
                  />
                  {/* 버튼 글자가 잘리지 않게 줄이지 않는다 */}
                  <HStack gap={1} align="end" style={{ flexShrink: 0, whiteSpace: 'nowrap' }}>
                    <Button label={open ? '저장' : '암호 걸고 열기'} variant="primary" size="sm" isLoading={busy} isDisabled={pwDraft.length < 4 || pwDraft.length > 64} clickAction={() => changePassword(pwDraft)} />
                  <Button label="취소" variant="ghost" size="sm" onClick={() => setPwDraft(null)} />
                  </HStack>
                </HStack>
              )}
              {pwDraft !== null && (
                <Text type="supporting" color="secondary">
                  암호는 이 PC에도 남지 않습니다. 받는 사람에게 링크와 따로 전하세요. 링크를 닫았다가 다시 열면 암호도 풀립니다.
                </Text>
              )}
            </VStack>
          )}
          {error && <Banner status="error" title="공유 설정을 바꾸지 못했습니다" description={error} />}
          {open && (comments?.length || commentError) ? (
            <VStack gap={2}>
              <Divider label={`받은 의견 ${comments?.length ?? 0}개`} />
              {commentError && <Banner status="error" title="의견을 불러오지 못했습니다" description={commentError} />}
              <div className="share-comments-scroll">
                <CommentList comments={comments ?? []} onDelete={removeComment} />
              </div>
            </VStack>
          ) : open && comments ? (
            <Text type="supporting" color="secondary">
              아직 받은 의견이 없습니다. 링크를 받은 사람은 로그인 없이 의견을 남길 수 있습니다.
            </Text>
          ) : null}
          <Divider />
          <HStack gap={2} align="center">
            <Text type="supporting" color="secondary">
              {busy ? '바꾸는 중…' : copied ? '링크를 복사했습니다' : open ? (status.locked ? '링크와 암호가 있는 사람만 볼 수 있습니다' : '링크가 있는 누구나 볼 수 있습니다') : '본인만 볼 수 있습니다'}
            </Text>
            <span style={{ flexGrow: 1 }} />
            <Button
              label={open ? '링크 복사' : '링크 닫힘'}
              variant={open ? 'primary' : 'secondary'}
              icon={open ? <LinkIcon width={16} height={16} /> : <LockClosedIcon width={16} height={16} />}
              isDisabled={!open || !status.link || busy}
              clickAction={copyLink}
            />
          </HStack>
        </VStack>
        </div>
      )}
    </Dialog>
  );
}
