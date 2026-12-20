import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
export default defineConfig({
  base: './',
  plugins: [react()],
  resolve: { alias: { '@shared': resolve('src/shared'), '@renderer': resolve('src') } },
  build: { rollupOptions: { input: ['index.html', 'orb.html', 'selectionPill.html', 'screenshotOverlay.html'] } },
})
