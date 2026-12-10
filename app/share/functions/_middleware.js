// 공유 사이트 모든 응답에 보안 헤더를 붙인다.
// 공유 기록·의견은 남이 쓴 글이라, 원격 이미지·스크립트·프레임을 CSP로 한 번 더 막는다
// (화면의 SafeMarkdown이 원격 이미지를 링크로 바꾸지만, 놓친 경우에도 열람자 IP가 새지 않게).
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "img-src 'self' data: blob:",
  "font-src 'self' data: https://fonts.gstatic.com",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'",
].join('; ');

export async function onRequest({ next }) {
  const res = await next();
  const out = new Response(res.body, res);
  out.headers.set('Content-Security-Policy', CSP);
  out.headers.set('X-Content-Type-Options', 'nosniff');
  out.headers.set('Referrer-Policy', 'no-referrer');
  out.headers.set('X-Frame-Options', 'DENY');
  return out;
}
