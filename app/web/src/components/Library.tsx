// 자료함: 서비스 소개·타깃·정책서 같은 자주 쓰는 자료를 저장해 두고 토론·리뷰·발굴을 시작할 때 붙인다.
// '항상 붙이기'를 켠 자료(기본 맥락 카드)는 시작 화면에서 처음부터 골라져 있다.
import { useEffect, useRef, useState } from 'react';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { HStack, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { TextArea } from '@astryxdesign/core/TextArea';
import { Switch } from '@astryxdesign/core/Switch';
import { Banner } from '@astryxdesign/core/Banner';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { api, readFileBase64, type LibraryItem } from '../api';
import { DOC_ACCEPT } from './Attachments';

// 고른 자료를 각 기능의 '참고 자료' 글로 만든다
export function libraryContext(items: LibraryItem[], ids: string[]) {
  return items
    .filter((x) => ids.includes(x.id))
    .map((x) => `## ${x.name}\n${x.text}`)
    .join('\n\n');
}

// 시작 화면용: 자료 목록과 고른 자료 id. 처음 불러올 때 '항상 붙이기' 자료를 골라 둔다.
export function useLibrary() {
  const [items, setItems] = useState<LibraryItem[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const ready = useRef(false);
  useEffect(() => {
    api
      .library()
      .then((list) => {
        setItems(list);
        if (!ready.current) {
          ready.current = true;
          setPicked(list.filter((x) => x.always).map((x) => x.id));
        }
      })
      .catch((e) => setLoadError(e instanceof Error ? e.message : String(e)));
  }, []);
  const context = libraryContext(items, picked);
  return { items, setItems, picked, setPicked, context, loadError };
}

// 시작 화면에 넣는 줄: 자료 칩(누르면 붙이기/빼기) + 자료함 관리 버튼
// limit: 이 기능이 AI에게 넘기는 참고 자료 글자 수 한도 (넘으면 뒷부분이 잘린다고 알린다)
// used: 함께 붙는 다른 자료(링크로 가져온 글 등)의 글자 수
export function LibraryPicker({ lib, limit, used = 0 }: { lib: ReturnType<typeof useLibrary>; limit: number; used?: number }) {
  const [managing, setManaging] = useState(false);
  const { items, picked, setPicked } = lib;
  const total = lib.context.length + used;
  const over = lib.context.length > 0 && total > limit;
  return (
    <VStack gap={1.5}>
      <HStack gap={1.5} align="center" wrap="wrap">
        <Text type="supporting" weight="semibold">
          자료함
        </Text>
        {lib.loadError && (
          <Text type="supporting" color="secondary">
            자료함을 불러오지 못했습니다. {lib.loadError}
          </Text>
        )}
        {items.length === 0 && !lib.loadError && (
          <Text type="supporting" color="secondary">
            서비스 소개·타깃·정책서를 저장해 두면 시작할 때 한 번에 붙일 수 있습니다.
          </Text>
        )}
        {items.map((x) => {
          const on = picked.includes(x.id);
          return (
            <button
              key={x.id}
              type="button"
              className="lib-chip"
              aria-pressed={on}
              title={on ? '이 자료를 빼기' : '이 자료를 붙이기'}
              onClick={() => setPicked((prev) => (on ? prev.filter((p) => p !== x.id) : [...prev, x.id]))}
            >
              {on ? '✓ ' : '+ '}
              {x.name}
            </button>
          );
        })}
        <Button label={items.length ? '관리' : '자료 추가'} variant="ghost" size="sm" onClick={() => setManaging(true)} />
      </HStack>
      {over && (
        <Text type="supporting" color="secondary">
          {used ? '첨부 자료와 합쳐' : '고른 자료가'} {total.toLocaleString()}자라 AI에는 앞부분 약 {limit.toLocaleString()}자만 전달됩니다{used ? ' (첨부 자료가 먼저, 자료함은 뒤에 붙습니다)' : ''}. 꼭 필요한 자료만 고르세요.
        </Text>
      )}
      {managing && (
        <LibraryDialog
          items={items}
          onClose={() => setManaging(false)}
          onSaved={(list, addedId) => {
            lib.setItems(list);
            // 지운 자료는 빼고, 새로 추가한 자료는 바로 붙인다
            const ids = new Set(list.map((x) => x.id));
            setPicked((prev) => [...prev.filter((p) => ids.has(p)), ...(addedId && !prev.includes(addedId) ? [addedId] : [])]);
          }}
        />
      )}
    </VStack>
  );
}

function LibraryDialog({ items, onClose, onSaved }: { items: LibraryItem[]; onClose: () => void; onSaved: (list: LibraryItem[], addedId?: string) => void }) {
  const [editing, setEditing] = useState<LibraryItem | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  async function run(job: () => Promise<{ list: LibraryItem[]; addedId?: string }>) {
    // 저장 중에 또 누르면 같은 자료가 두 번 생기므로 막는다
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const { list, addedId } = await job();
      onSaved(list, addedId);
      setEditing(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
  const saveItem = (it: LibraryItem) =>
    run(async () => {
      const r = await api.saveLibraryItem(it);
      return { list: r.list, addedId: it.id ? undefined : r.id };
    });
  const removeItem = (id: string) => run(async () => ({ list: await api.deleteLibraryItem(id) }));

  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={620}>
      <DialogHeader title="자료함" onOpenChange={(open) => !open && onClose()} />
      <div className="share-dialog-body">
        <VStack gap={4} paddingBlockStart={2}>
          <Text type="supporting" color="secondary">
            자주 쓰는 자료를 저장해 두고 토론·리뷰·발굴을 시작할 때 붙입니다. '항상 붙이기'를 켜면 시작 화면에서 처음부터 골라져 있습니다. 이 PC에만 저장됩니다.
          </Text>
          {error && <Banner status="error" title="저장하지 못했습니다" description={error} />}
          {editing ? (
            <ItemEditor
              item={editing}
              busy={busy}
              onCancel={() => {
                setError(null);
                setEditing(null);
              }}
              onSave={saveItem}
            />
          ) : (
            <>
              {items.map((x) => (
                <Card key={x.id} padding={3}>
                  <HStack gap={2} align="center">
                    <StackItem size="fill">
                      <VStack gap={0.5}>
                        <Text weight="semibold">{x.name}</Text>
                        <Text type="supporting" color="secondary" maxLines={1}>
                          {x.text.length.toLocaleString()}자 · {x.text.slice(0, 80)}
                        </Text>
                      </VStack>
                    </StackItem>
                    {/* 이름이 길어도 버튼 글자가 잘리지 않게 오른쪽 묶음은 줄이지 않는다 */}
                    <HStack gap={1} align="center" style={{ flexShrink: 0, whiteSpace: 'nowrap' }}>
                      <Switch label="항상 붙이기" size="sm" value={x.always} isDisabled={busy} onChange={(on) => saveItem({ ...x, always: on })} />
                      <Button label="수정" variant="ghost" size="sm" onClick={() => setEditing(x)} />
                      <Button
                        label="삭제"
                        variant="ghost"
                        size="sm"
                        isDisabled={busy}
                        onClick={() => {
                          if (confirm(`'${x.name}' 자료를 지울까요?`)) removeItem(x.id);
                        }}
                      />
                    </HStack>
                  </HStack>
                </Card>
              ))}
              <Divider />
              <HStack justify="end">
                <Button label="+ 새 자료" variant="primary" size="sm" onClick={() => setEditing({ id: '', name: '', text: '', always: false })} />
              </HStack>
            </>
          )}
        </VStack>
      </div>
    </Dialog>
  );
}

function ItemEditor({ item, busy, onCancel, onSave }: { item: LibraryItem; busy: boolean; onCancel: () => void; onSave: (it: LibraryItem) => void }) {
  const [name, setName] = useState(item.name);
  const [text, setText] = useState(item.text);
  const [always, setAlways] = useState(item.always);
  const [loading, setLoading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  async function fromFile(f: File) {
    setLoading(true);
    setFileError(null);
    try {
      const r = await api.parseFile(f.name, await readFileBase64(f));
      setText(r.text);
      if (!name.trim()) setName(f.name.replace(/\.[^.]+$/, ''));
    } catch (e) {
      setFileError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }

  return (
    <VStack gap={3}>
      <TextInput label="이름" value={name} onChange={setName} placeholder="예: 서비스 소개, 환불 정책서" width="100%" hasAutoFocus />
      <TextArea label="내용" value={text} onChange={setText} rows={10} placeholder="서비스 소개, 주요 타깃, 지켜야 할 제약 조건, 정책 문서 내용 등" width="100%" />
      <HStack gap={2} align="center" wrap="wrap">
        <input
          ref={fileRef}
          type="file"
          accept={DOC_ACCEPT}
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) fromFile(f);
            e.target.value = '';
          }}
        />
        <Button label="파일에서 불러오기" variant="secondary" size="sm" isLoading={loading} onClick={() => fileRef.current?.click()} />
        <Switch label="항상 붙이기" size="sm" value={always} onChange={setAlways} />
        <span style={{ flexGrow: 1 }} />
        <Button label="취소" variant="ghost" size="sm" onClick={onCancel} />
        <Button label="저장" variant="primary" size="sm" isLoading={busy} isDisabled={busy || !name.trim() || !text.trim()} onClick={() => onSave({ ...item, name: name.trim(), text, always })} />
      </HStack>
      {fileError && <Banner status="error" title="파일을 읽지 못했습니다" description={fileError} />}
    </VStack>
  );
}
