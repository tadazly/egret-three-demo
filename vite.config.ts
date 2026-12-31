import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    rollupOptions: {
      input: ['index.html', 'credits.html'],
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/three/build/')) return 'three'
          if (
            id.includes('/vendor/egret-three-adapter/') ||
            id.includes('/node_modules/egret-three-adapter/')
          )
            return 'e3a'
        },
      },
    },
    // Three.js 和 E3A 各自是不可拆分的运行时。
    chunkSizeWarningLimit: 800,
  },
})
