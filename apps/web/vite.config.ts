import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig(({ command, mode, isPreview }) => ({
  define: { __NEXORA_DEMO__: JSON.stringify(command === 'serve' && !isPreview && mode === 'demo') },
  optimizeDeps: { include: ['@nexora/contracts'] },
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { host: 'localhost', port: 5173, strictPort: true },
  build: { target: 'es2022' },
}));
