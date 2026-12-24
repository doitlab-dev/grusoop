// 설정 창의 영역 이름. 주소(#/settings/영역)로 바로 열 수 있다.
export const PANEL_IDS = ['agents', 'install', 'usage', 'chat', 'personas', 'roles', 'templates', 'integrations', 'theme', 'app'] as const;

export type PanelId = (typeof PANEL_IDS)[number];

export function isPanelId(value: string | undefined): value is PanelId {
  return (PANEL_IDS as readonly string[]).includes(value ?? '');
}
