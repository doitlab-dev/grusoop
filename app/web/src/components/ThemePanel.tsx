// 설정 > 테마: 작은 화면 그림을 보고 고른다. 누르면 바로 바뀐다.
import { useState } from 'react';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { VStack } from '@astryxdesign/core/VStack';
import { MagnifyingGlassIcon } from '@heroicons/react/24/outline';
import { setTheme, SYSTEM, THEMES, useThemeChoice, type AppTheme, type ThemeGroup } from '../themes';

const GROUPS: ThemeGroup[] = ['기본', '밝은 테마', '어두운 테마'];
const [WHITE, CHARCOAL] = THEMES;
const SYSTEM_NAME = '시스템 설정 따르기';

// 왼쪽 메뉴, 글줄, 강조 버튼만 있는 축소판
export function ThemePreview({ c, half = false }: { c: AppTheme['c']; half?: boolean }) {
  const [side, main, , line, text, sub, accent] = c;
  return (
    <span className={half ? 'theme-shot half' : 'theme-shot'} style={{ background: main }}>
      <span className="theme-shot-side" style={{ background: side, borderColor: line }}>
        <i style={{ background: accent }} />
        <i style={{ background: sub }} />
        <i style={{ background: sub }} />
      </span>
      <span className="theme-shot-main">
        <i style={{ background: text }} />
        <i style={{ background: sub }} />
        <b style={{ background: accent }} />
      </span>
    </span>
  );
}

export function ThemePanel() {
  const choice = useThemeChoice();
  const [q, setQ] = useState('');
  const word = q.trim().toLowerCase();
  const match = (name: string) => name.toLowerCase().includes(word);
  const found = THEMES.filter((t) => match(t.name) || match(t.id)); // id로도 찾아 'rose'로 Rosé를 찾을 수 있게
  const system = match(SYSTEM_NAME);

  return (
    <VStack gap={5}>
      <TextInput label="테마 검색" isLabelHidden size="sm" startIcon={MagnifyingGlassIcon} placeholder="테마 검색" value={q} onChange={setQ} width="100%" />
      {GROUPS.map((g) => {
        const list = found.filter((t) => t.group === g);
        const withSystem = g === '기본' && system;
        if (!list.length && !withSystem) return null;
        return (
          <VStack key={g} gap={1.5}>
            <Text type="supporting" weight="semibold" color="secondary">
              {g}
            </Text>
            <div className="theme-grid" role="group" aria-label={g}>
              {list.map((t) => (
                <button key={t.id} type="button" aria-pressed={choice === t.id} onClick={() => setTheme(t.id)}>
                  <ThemePreview c={t.c} />
                  <span>{t.name}</span>
                </button>
              ))}
              {withSystem && (
                <button type="button" aria-pressed={choice === SYSTEM} onClick={() => setTheme(SYSTEM)}>
                  <span className="theme-split">
                    <ThemePreview c={WHITE.c} />
                    <ThemePreview c={CHARCOAL.c} half />
                  </span>
                  <span>{SYSTEM_NAME}</span>
                </button>
              )}
            </div>
          </VStack>
        );
      })}
      {!found.length && !system && <Text color="secondary">찾는 테마가 없습니다.</Text>}
    </VStack>
  );
}
