import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig(function (_a) {
    var mode = _a.mode;
    return ({
        base: mode === 'production' ? '/gugum/' : '/',
        plugins: [react()],
        server: {
            port: 5173,
            proxy: {
                '/api': {
                    target: process.env.VITE_API_PROXY_TARGET || 'http://localhost:18080',
                    changeOrigin: true,
                    headers: { Host: process.env.VITE_API_PROXY_HOST || 'hehmde-pi.local' },
                    rewrite: function (path) { return "".concat(process.env.VITE_API_PROXY_PREFIX || '/gugum').concat(path); },
                },
            },
        },
    });
});
