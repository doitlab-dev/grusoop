import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 링크로 공유한 기록을 보는 화면만 따로 빌드한다 → app/share/dist (Cloudflare Pages에 올라간다)
// 주소가 없는 경로(/s/<토큰>)는 Pages가 index.html을 대신 보내 준다. app/web 폴더에서 실행한다.
// publicDir·outDir는 root(share 폴더) 기준 경로다. privacy.html은 개인정보처리방침(/privacy, Microsoft Store 등록용)이다.
export default defineConfig({
  plugins: [react()],
  root: 'share',
  publicDir: '../public',
  build: {
    outDir: '../../share/dist',
    emptyOutDir: true,
    rollupOptions: {
      input: { index: 'share/index.html', privacy: 'share/privacy.html' },
    },
  },
});
