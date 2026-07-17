import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
    plugins: [react()],
    server: {
        port: 5173,
        proxy: {
            '/api': {
                target: 'http://hehmde-pi.local:8080',
                changeOrigin: true,
                rewrite: function (path) { return "/gugum".concat(path); },
            },
        },
    },
});
