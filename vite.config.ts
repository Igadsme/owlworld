import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const server = process.env.OWLWORLD_SERVER ?? 'http://127.0.0.1:8787';
const proxy = { '/api': server, '/ws': { target: server, ws: true } };

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // Automated tests build with `--mode e2e`. Every other build replaces this with `false`, and the
  // bundler then removes the hooks entirely.
  define: { __TEST_HOOKS__: JSON.stringify(mode === 'e2e') },
  server: { port: 5173, proxy },
  preview: { port: 4173, proxy },
  build: {
    target: 'es2022',
    outDir: mode === 'e2e' ? 'dist-e2e' : 'dist',
    // The content security policy allows fonts from files, not data URLs.
    assetsInlineLimit: (file) => (file.endsWith('.woff2') ? false : undefined),
    chunkSizeWarningLimit: 800,
    rollupOptions: {
      output: { manualChunks: { three: ['three'], react: ['react', 'react-dom'] } },
    },
  },
}));
