import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';

export default defineConfig(({ mode, command }) => {
  // Backend .env is only needed by the local proxy. Loading its development
  // NODE_ENV during a build makes Vite bundle React's development runtime.
  const backendEnv = command === 'serve' ? loadEnv(mode, fileURLToPath(new URL('../backend', import.meta.url)), '') : {};
  const env = {...backendEnv,...loadEnv(mode,fileURLToPath(new URL('./', import.meta.url)),''),...process.env};
  const origin = new URL(env.CLIENT_ORIGIN || 'http://127.0.0.1:5173');
  return {
    plugins: [react(), tailwind()],
    base:env.VITE_BASE_PATH||'/',
    server: {
      host: '127.0.0.1', port: Number(origin.port || 80), strictPort: true,
      proxy: { '/api': `http://127.0.0.1:${env.PORT || 4000}` }
    },
    build: { rollupOptions: { output: { manualChunks: {
      react: ['react', 'react-dom/client', 'react-dom', 'react-router-dom'],
      query: ['@tanstack/react-query', 'axios', 'zustand'], motion: ['motion/react'],
      charts: ['chart.js', 'react-chartjs-2']
    } } } }
  };
});
