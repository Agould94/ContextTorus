import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true
      }
    }
  },
  preview: {
    // Mirror the production framing policy locally so cross-origin iframe
    // embedding can be verified before deploy (see netlify.toml)
    headers: {
      'Content-Security-Policy':
        "frame-ancestors 'self' https://alexandergould.dev https://www.alexandergould.dev http://localhost:5999"
    },
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true
      }
    }
  }
});
