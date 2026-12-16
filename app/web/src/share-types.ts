// 링크 공유: 앱(공유 창)과 공유 보기 화면(share.html)이 함께 쓰는 데이터 형태

export type ShareKind = 'debate' | 'review';

// private: 나만 (링크가 닫혀 있다) / link: 링크가 있는 모든 사용자
export type ShareAccess = 'private' | 'link';

// 공유 시점의 기록. 공유 서버에는 이 내용만 올라간다.
export interface ShareSnapshot {
  kind: ShareKind;
  title: string;
  meta: string;
  data: Record<string, unknown>;
}

// 공유 보기 화면이 받는 내용
export interface SharedRecord extends ShareSnapshot {
  updatedAt: string;
  // 링크 유지 기간이 끝나는 때 (없으면 닫을 때까지 열려 있다)
  expiresAt?: string | null;
  // 열람 암호가 걸려 있는지
  locked?: boolean;
}

// 링크 유지 기간(일). null이면 닫을 때까지 계속
export type ShareExpiryDays = 7 | 30 | 90 | null;

// 링크를 받은 사람이 남긴 의견 (about: 어디에 대한 의견인지, 없으면 전체)
export interface ShareComment {
  id: string;
  name: string;
  text: string;
  about: string | null;
  at: string;
}

// 앱이 로컬 서버에서 받는 공유 상태
export interface ShareStatus {
  access: ShareAccess;
  link: string | null;
  updatedAt: string | null;
  expiresAt?: string | null;
  // 열람 암호가 걸려 있는지
  locked?: boolean;
}
