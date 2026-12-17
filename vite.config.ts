import { defineConfig } from 'vite'
export default defineConfig({
  root: 'client',
  build: { outDir: '../dist/public', emptyOutDir: true, assetsInlineLimit: 0 },
})
