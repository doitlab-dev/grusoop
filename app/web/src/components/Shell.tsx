// 앱 틀: 왼쪽 메뉴(로고, 기록 목록), 위 막대(화면 제목), 가운데 흰 패널
import type { ReactNode } from 'react';
import { HStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import { Sidebar } from './Sidebar';

export function Shell({
  title,
  crumb,
  actions,
  wide = false,
  bare = false,
  flush = false,
  children,
}: {
  title: string;
  crumb?: string;
  actions?: ReactNode;
  wide?: boolean;
  bare?: boolean; // 위 막대와 흰 패널 없이 화면 전체를 쓴다 (작업실)
  flush?: boolean; // 위 막대는 두고, 그 아래를 회색 여백 없이 화면이 직접 나눠 쓴다 (토론·리뷰)
  children: ReactNode;
}) {
  if (bare) {
    return (
      <div className="shell bare" aria-label={title}>
        <Sidebar />
        <div className="main main-bare">{children}</div>
      </div>
    );
  }
  return (
    <div className="shell">
      <Sidebar />
      <div className="main">
        <header className="topbar">
          <Text type="large" weight="semibold">
            {title}
          </Text>
          {crumb && (
            <Text color="secondary" maxLines={1} hasTruncateTooltip style={{ minWidth: 0, flex: "0 1 auto" }}>
              / {crumb}
            </Text>
          )}
          <span style={{ flexGrow: 1 }} />
          <HStack gap={2} align="center" wrap="wrap">
            {actions}
          </HStack>
        </header>
        {flush ? (
          <div className="main-flush">{children}</div>
        ) : (
          <div className="panel-wrap">
            <div className="panel">
              <div className={wide ? 'content wide' : 'content'}>{children}</div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
