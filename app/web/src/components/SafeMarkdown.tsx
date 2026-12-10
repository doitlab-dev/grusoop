// AI 답변·공유 기록 같은 외부에서 온 글을 Markdown으로 그릴 때 쓴다.
// @astryxdesign/core의 Markdown은 HTML 태그를 글자로 보여 주고(스크립트 실행 안 됨) javascript:·data: 링크를 막는다
// (0.7.16에서 직접 렌더링해 확인). 다만 원격 이미지는 바로 불러와서, 공유 링크를 연 사람의 IP·열람 시각이
// 이미지 주소의 서버로 새어 나갈 수 있다. 그래서 이미지 렌더러에서 원격 주소는 불러오지 않고 링크로 바꿔 보여 준다.
// (글을 정규식으로 고치면 참조형 이미지·작은따옴표 제목 등을 놓치고 코드 블록 예시를 깨뜨려서, 파서가 만든 이미지 노드에서 처리한다)
import { Markdown } from '@astryxdesign/core/Markdown';
import type { ComponentProps } from 'react';

type MarkdownProps = ComponentProps<typeof Markdown>;
type Props = Omit<MarkdownProps, 'children'> & { children: string };

// 이 앱(같은 출처) 안의 이미지와 붙여 넣은 이미지(data:·blob:)만 바로 그린다
const isLocal = (src: string) => /^(\/(?!\/)|data:image\/|blob:)/i.test(src.trim());

function SafeImage({ src, alt }: { src: string; alt: string }) {
  if (isLocal(src)) return <img src={src} alt={alt} style={{ maxWidth: '100%' }} />;
  return (
    <a href={src} target="_blank" rel="noopener noreferrer">
      이미지: {alt.trim() || '외부 이미지'}
    </a>
  );
}

export function SafeMarkdown({ children, components, ...rest }: Props) {
  return (
    <Markdown {...rest} components={{ ...components, image: SafeImage }}>
      {children ?? ''}
    </Markdown>
  );
}
