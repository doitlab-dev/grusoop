import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 개발 중에는 화면을 5173에서 띄우고, /api 요청은 로컬 서버(8787)로 넘긴다
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:8787' },
  },
});
