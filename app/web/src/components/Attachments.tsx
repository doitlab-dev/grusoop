// 토론·리뷰에 붙이는 자료: 화면 시안 이미지, Confluence·Jira·Notion 링크로 가져오는 문서
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { Banner } from '@astryxdesign/core/Banner';
import { IconButton } from '@astryxdesign/core/IconButton';
import { PaperClipIcon, PhotoIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { Token } from '@astryxdesign/core/Token';
import { isMac, usePastedImages } from '../drop';
import { api, IMAGE_ACCEPT, imageUrl, type ImageRef, type Seat } from '../api';
import { useApp } from '../state';

const MAX_IMAGES = 6;

// 진행 화면에서 첨부 이미지를 작게 보여 준다
export function ImageStrip({ sessionId, images }: { sessionId: string; images: ImageRef[] }) {
  if (!images?.length) return null;
  return (
    <HStack gap={2} wrap="wrap" align="center">
      <Text type="supporting" color="secondary">
        첨부 이미지
      </Text>
      {images.map((img) => (
        <a key={img.file} className="thumb small" href={imageUrl(sessionId, img)} target="_blank" rel="noreferrer" title={img.name}>
          <img src={imageUrl(sessionId, img)} alt={img.name} />
        </a>
      ))}
    </HStack>
  );
}

// 시작 화면의 '참고자료' 묶음: 파일·이미지, 지난 결정, 자료함, 링크를 한 상자에 줄로 모은다.
// 줄마다 이름은 왼쪽 칸(.material-label), 나머지는 오른쪽 칸에 맞춘다.
export function MaterialBox({ children }: { children: ReactNode }) {
  return (
    <VStack gap={2}>
      <HStack gap={2} align="center">
        <Text weight="semibold">참고자료</Text>
        <Text type="supporting" color="secondary">
          선택 사항
        </Text>
      </HStack>
      <div className="material">{children}</div>
    </VStack>
  );
}

// Confluence·Jira·Notion 링크를 넣으면 내용을 글로 가져온다
export function LinkImport({ onImported, label = '문서 링크', row = false }: { onImported: (doc: { name: string; text: string }) => void; label?: string; row?: boolean }) {
  const { go } = useApp();
  const [url, setUrl] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function load() {
    setError(null);
    setNotice(null);
    try {
      const doc = await api.importUrl(url);
      onImported(doc);
      setNotice(`'${doc.name}'을(를) 가져왔습니다 · ${doc.text.length.toLocaleString()}자`);
      setUrl('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  return (
    <VStack gap={2}>
      <HStack gap={row ? 1.5 : 2} align={row ? 'center' : 'end'}>
        {row && <span className="material-label">{label}</span>}
        <TextInput
          label={label}
          isLabelHidden={row}
          size={row ? 'sm' : 'md'}
          description={row ? undefined : 'Confluence 페이지, Jira 이슈, Notion 페이지'}
          value={url}
          onChange={setUrl}
          onEnter={load}
          placeholder={row ? 'Confluence·Jira·Notion 주소' : 'https://…'}
          width="100%"
        />
        <div style={{ flexShrink: 0 }}>
          <Button label="가져오기" variant="secondary" size={row ? 'sm' : 'md'} clickAction={load} isDisabled={!/^https?:\/\//.test(url.trim())} />
        </div>
      </HStack>
      {notice && <Text type="supporting" color="secondary">{notice}</Text>}
      {error && (
        <Banner
          status="error"
          title="가져오지 못했습니다"
          description={error}
          endContent={/설정되지 않았습니다/.test(error) ? <Button label="연동 설정" variant="secondary" size="sm" onClick={() => go('settings/integrations')} /> : undefined}
        />
      )}
    </VStack>
  );
}

// 작은 첨부 막대: 참고 문서와 이미지를 버튼으로 고르거나, 끌어다 놓거나, 이미지는 ⌘V(Ctrl+V)로 붙여넣는다
export function AttachBar({
  docs,
  onDocs,
  images,
  onImages,
  seats = [],
  label = '첨부',
  row = false,
}: {
  docs?: File[];
  onDocs?: (files: File[]) => void;
  images?: File[];
  onImages?: (files: File[]) => void;
  seats?: Seat[];
  label?: string;
  row?: boolean; // '참고자료' 묶음 안의 한 줄
}) {
  const { agents } = useApp();
  const docRef = useRef<HTMLInputElement>(null);
  const imgRef = useRef<HTMLInputElement>(null);
  const previews = useMemo(() => (images ?? []).map((f) => URL.createObjectURL(f)), [images]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);
  const addImages = (more: File[]) => onImages?.([...(images ?? []), ...more].slice(0, MAX_IMAGES));
  usePastedImages(onImages ? addImages : null);
  const blind = [...new Set(seats.filter((s) => agents?.find((a) => a.id === s.agentId)?.images === false).map((s) => s.label))];

  const empty = !docs?.length && !images?.length;

  return (
    <VStack gap={2}>
      <HStack gap={row ? 1.5 : 2} align="center" wrap={row ? 'nowrap' : 'wrap'}>
        {row ? (
          <>
            <span className="material-label">{label}</span>
            <span className="material-hint">
              {onDocs ? 'Word·PDF·PPT·Excel·한글·MD, ' : ''}이미지 {MAX_IMAGES}장까지. 끌어다 놓아도 됩니다
            </span>
          </>
        ) : (
          <>
            <Text weight="semibold">{label}</Text>
            <Text type="supporting" color="secondary">
              선택 사항
            </Text>
            <span style={{ flexGrow: 1 }} />
          </>
        )}
        {onDocs && (
          <>
            <input ref={docRef} type="file" hidden multiple accept={DOC_ACCEPT} onChange={(e) => (onDocs([...(docs ?? []), ...(e.target.files ?? [])]), (e.target.value = ''))} />
            <Button label="파일" variant="secondary" size="sm" icon={<PaperClipIcon width={14} height={14} />} onClick={() => docRef.current?.click()} />
          </>
        )}
        {onImages && (
          <>
            <input ref={imgRef} type="file" hidden multiple accept={IMAGE_ACCEPT} onChange={(e) => (addImages([...(e.target.files ?? [])]), (e.target.value = ''))} />
            <Button label="이미지" variant="secondary" size="sm" icon={<PhotoIcon width={14} height={14} />} onClick={() => imgRef.current?.click()} isDisabled={(images?.length ?? 0) >= MAX_IMAGES} />
          </>
        )}
      </HStack>
      {!empty ? (
        <HStack gap={2} wrap="wrap" align="center" className={row ? 'material-body' : undefined}>
          {(docs ?? []).map((f, i) => (
            <Token key={`${f.name}-${i}`} label={f.name} size="md" onRemove={() => onDocs?.((docs ?? []).filter((_, j) => j !== i))} />
          ))}
          {(images ?? []).map((f, i) => (
            <div key={`${f.name}-${i}`} className="thumb small">
              <img src={previews[i]} alt={f.name} />
              <IconButton label={`${f.name} 빼기`} variant="secondary" size="sm" icon={<XMarkIcon width={12} height={12} />} onClick={() => onImages?.((images ?? []).filter((_, j) => j !== i))} />
            </div>
          ))}
        </HStack>
      ) : row ? null : (
        <Text type="supporting" color="secondary">
          {onDocs ? 'DOCX, PDF, PPTX, XLSX, HWPX, MD 문서와 ' : ''}
          {onImages ? `화면 시안 같은 이미지(${MAX_IMAGES}장까지)` : ''}를 버튼으로 고르거나 창에 끌어다 놓으세요.{onImages ? ` 이미지는 ${isMac ? '⌘V' : 'Ctrl+V'}로 붙여넣어도 됩니다.` : ''}
        </Text>
      )}
      {(images?.length ?? 0) > 0 && blind.length > 0 && (
        <Text type="supporting" color="secondary">
          {blind.join(', ')}은(는) 이미지를 볼 수 없어 글만 보고 판단합니다.
        </Text>
      )}
    </VStack>
  );
}

export const DOC_ACCEPT = '.docx,.pdf,.pptx,.xlsx,.hwpx,.md,.txt';
