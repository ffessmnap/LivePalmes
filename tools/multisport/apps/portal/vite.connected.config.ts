import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath } from 'node:url';

export default defineConfig(({ mode }) => ({
  plugins: [vue()],
  base: './',
  build: {
    outDir: mode === 'admin' ? '../../.local/portal-admin-dist' : '../../.local/portal-connected-dist',
    emptyOutDir: true,
    rollupOptions: { input: fileURLToPath(new URL('./connected.html', import.meta.url)) },
  },
}));
