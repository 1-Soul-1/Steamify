import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1', // Явно указываем IPv4-адрес
    allowedHosts: true, // Разрешаем запросы с домена туннеля
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:8000',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
      '/go': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/go/, ''),
        ws: true,
      },
      '/hls': {
        target: 'http://127.0.0.1:8080',
        changeOrigin: true,
      },
    },
  },
})