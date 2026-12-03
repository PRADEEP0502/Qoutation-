import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// In production the Spring Boot API is expected at /api (proxy it in dev).
export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": "/src" } },
  server: { proxy: { '/api': { target: 'http://localhost:8080', changeOrigin: true }, '/actuator': { target: 'http://localhost:8080', changeOrigin: true } } },
})
