import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // The API runs on :8080 in development; proxying keeps everything same-origin so
    // session cookies and OAuth redirect URIs work exactly as in production.
    proxy: {
      '/api': { target: 'http://localhost:8080', changeOrigin: false, xfwd: true },
    },
  },
})
