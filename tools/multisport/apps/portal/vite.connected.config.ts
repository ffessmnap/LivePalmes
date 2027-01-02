import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import { fileURLToPath } from 'node:url';
export default defineConfig({ plugins: [vue()], base: './', build: { outDir: '../../.local/portal-connected-dist', emptyOutDir: true, rollupOptions: { input: fileURLToPath(new URL('./connected.html', import.meta.url)) } } });