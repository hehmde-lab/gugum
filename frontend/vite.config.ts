import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_');
  return {
    base: mode === 'production' ? '/gugum/' : '/',
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: env.VITE_API_PROXY_TARGET || 'http://localhost:18080',
          changeOrigin: true,
          headers: { Host: env.VITE_API_PROXY_HOST || 'hehmde-pi.local' },
          rewrite: (path) => `${env.VITE_API_PROXY_PREFIX ?? '/gugum'}${path}`,
        },
      },
    },
  };
});
