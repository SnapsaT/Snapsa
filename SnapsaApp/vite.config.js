import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';
import wasm from 'vite-plugin-wasm';

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [
    react(),
    wasm(),
  ],
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
    },
  },
  server: {
    port: 4040,
    host: true,
    allowedHosts: ['snapsa-ahdb.onrender.com'],
  },
  preview: {
    allowedHosts: ['snapsa-ahdb.onrender.com'],
  },
  build: {
    outDir: 'dist',
    target: 'esnext',   // modern phones handle this natively, so the broken top-level-await plugin is no longer needed
    sourcemap: false,   // maps are never used by the app, and they were being packed into the APK
    // WASM files need to be handled correctly
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'framer-motion'],
          icons: ['lucide-react'],
          i18n: ['i18next', 'react-i18next'],
        },
      },
    },
  },
  // Ensure WASM files are treated as assets
  optimizeDeps: { esbuildOptions: { target: 'esnext' } },
  assetsInclude: ['**/*.wasm'],
  // Real builds: every console.log / debugger is stripped out, so nothing (addresses, tokens, debug text) is ever printed by the app
  esbuild: mode === 'production' ? { drop: ['console', 'debugger'], legalComments: 'none' } : {},
}));
