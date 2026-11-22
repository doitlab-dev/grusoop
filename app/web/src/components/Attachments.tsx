// 토론·리뷰에 붙이는 자료: 화면 시안 이미지, Confluence·Jira·Notion 링크로 가져오는 문서
import { useEffect, useMemo, useState } from 'react';
import { HStack, VStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Button } from '@astryxdesign/core/Button';
import { TextInput } from '@astryxdesign/core/TextInput';
import { FileInput } from '@astryxdesign/core/FileInput';
import { Banner } from '@astryxdesign/core/Banner';
import { IconButton } from '@astryxdesign/core/IconButton';
import { XMarkIcon } from '@heroicons/react/24/outline';
import { api, IMAGE_ACCEPT, imageUrl, type ImageRef, type Seat } from '../api';
import { useApp } from '../state';

const MAX_IMAGES = 6;

export function ImageAttach({ files, onChange, seats }: { files: File[]; onChange: (files: File[]) => void; seats: Seat[] }) {
  const { agents } = useApp();
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);
  // 이미지를 못 보는 AI가 끼어 있으면 미리 알린다
  const blind = [...new Set(seats.filter((s) => agents?.find((a) => a.id === s.agentId)?.images === false).map((s) => s.label))];

  return (
    <VStack gap={2}>
      <FileInput
        label="화면 시안·이미지"
        isOptional
        description={`PNG, JPG, GIF, WEBP · ${MAX_IMAGES}장까지, 한 장에 5MB까지. 이미지를 볼 수 있는 AI는 문서와 함께 봅니다.`}
        value={files}
        onChange={(v) => onChange((Array.isArray(v) ? v : v ? [v] : []).slice(0, MAX_IMAGES))}
        accept={IMAGE_ACCEPT}
        isMultiple
        maxFiles={MAX_IMAGES}
        mode="dropzone"
      />
      {files.length > 0 && (
        <HStack gap={2} wrap="wrap">
          {files.map((f, i) => (
            <div key={`${f.name}-${i}`} className="thumb">
              <img src={previews[i]} alt={f.name} />
              <IconButton
                label={`${f.name} 빼기`}
                variant="secondary"
                size="sm"
                icon={<XMarkIcon width={12} height={12} />}
                onClick={() => onChange(files.filter((_, j) => j !== i))}
              />
            </div>
          ))}
        </HStack>
      )}
      {files.length > 0 && blind.length > 0 && (
        <Text type="supporting" color="secondary">
          {blind.join(', ')}은(는) 이미지를 볼 수 없어 글만 보고 판단합니다.
        </Text>
      )}
    </VStack>
  );
}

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

// Confluence·Jira·Notion 링크를 넣으면 내용을 글로 가져온다
export function LinkImport({ onImported, label = '문서 링크' }: { onImported: (doc: { name: string; text: string }) => void; label?: string }) {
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
      <HStack gap={2} align="end">
        <TextInput label={label} description="Confluence 페이지, Jira 이슈, Notion 페이지" value={url} onChange={setUrl} onEnter={load} placeholder="https://…" width="100%" />
        <Button label="가져오기" variant="secondary" clickAction={load} isDisabled={!/^https?:\/\//.test(url.trim())} />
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
