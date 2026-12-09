import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: Number(process.env.GENESIS_PORT || 5173),
    strictPort: true,
    proxy: { '/api': 'http://127.0.0.1:' + (process.env.GENESIS_API_PORT || '8787') }
  }
})
