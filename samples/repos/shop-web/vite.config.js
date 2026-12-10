import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: Number(process.env.PORT ?? 5400),
    strictPort: true,
    proxy: {
      '/api': {
        target: process.env.GATEWAY_URL ?? 'http://localhost:5410',
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
});
