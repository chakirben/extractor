import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const API = process.env.API_URL ?? 'http://127.0.0.1:8000'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Same-origin /api keeps <video> frames readable by canvas (no CORS tainting).
    proxy: { '/api': { target: API, changeOrigin: true } },
  },
})
