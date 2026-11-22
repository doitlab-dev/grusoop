// 세션 공유 대화상자: 나만 / 링크가 있는 모든 사용자, 링크 복사. 로그인 없이 링크를 받은 사람은 브라우저에서 결과만 본다.
import { useEffect, useState } from 'react';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
import { Banner } from '@astryxdesign/core/Banner';
import { Divider } from '@astryxdesign/core/Divider';
import { Spinner } from '@astryxdesign/core/Spinner';
import { LinkIcon, LockClosedIcon } from '@heroicons/react/24/outline';
import { api } from '../api';
import type { ShareAccess, ShareKind, ShareStatus } from '../share-types';

export interface ShareSource {
  localId: string;
  kind: ShareKind;
  title: string;
  meta: string;
  data: Record<string, unknown>;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function ShareDialog({ isOpen, onOpenChange, source }: { isOpen: boolean; onOpenChange: (open: boolean) => void; source: ShareSource }) {
  const [status, setStatus] = useState<ShareStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const snapshot = { kind: source.kind, title: source.title, meta: source.meta, data: source.data };

  // 열 때마다 공유 상태를 읽고, 링크가 열려 있으면 지금까지의 내용으로 바꿔 올린다
  useEffect(() => {
    if (!isOpen) return;
    let gone = false;
    setStatus(null);
    setError(null);
    setCopied(false);
    api
      .shareStatus(source.localId)
      .then((s) => (s.access === 'link' ? api.setShare(source.localId, 'link', snapshot) : s))
      .then((s) => !gone && setStatus(s))
      .catch((e) => {
        if (gone) return;
        setError(errorText(e));
        setStatus({ access: 'private', link: null, updatedAt: null });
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
      setStatus(await api.setShare(source.localId, access, access === 'link' ? snapshot : undefined));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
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
        <VStack gap={4} paddingBlockStart={2}>
          <RadioList label="일반 액세스" value={status.access} onChange={changeAccess} isDisabled={busy}>
            <RadioListItem value="private" label="나만" description="이 PC의 Grusoop에서만 볼 수 있습니다." />
            <RadioListItem value="link" label="링크가 있는 모든 사용자" description="링크가 있는 사람은 로그인 없이 볼 수 있지만 편집할 수는 없습니다." />
          </RadioList>
          {open && (
            <Text type="supporting" color="secondary">
              공유한 뒤에 바뀐 내용은 이 창을 다시 열면 링크에 반영됩니다. 개인정보나 외부 고객 자료가 들어 있지 않은지 확인하세요.
            </Text>
          )}
          {error && <Banner status="error" title="공유 설정을 바꾸지 못했습니다" description={error} />}
          <Divider />
          <HStack gap={2} align="center">
            <Text type="supporting" color="secondary">
              {busy ? '바꾸는 중…' : copied ? '링크를 복사했습니다' : open ? '링크가 있는 누구나 볼 수 있습니다' : '본인만 볼 수 있습니다'}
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
      )}
    </Dialog>
  );
}
