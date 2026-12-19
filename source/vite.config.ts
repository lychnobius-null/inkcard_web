import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { VitePWA } from 'vite-plugin-pwa'

const notices = ['epdoptimize', 'rgbquant', 'lucide-vue-next', 'vue', 'workbox-core']
  .map((name) => name + '\n' + readFileSync('node_modules/' + name + '/LICENSE', 'utf8'))
  .join('\n\n')

export default defineConfig({
  base: './',
  optimizeDeps: { exclude: ['epdoptimize'] },
  worker: { format: 'es' },
  plugins: [
    vue(),
    {
      name: 'inkcard-notices',
      configureServer(server) {
        server.middlewares.use('/licenses.txt', (_, res) => {
          res.setHeader('Content-Type', 'text/plain; charset=utf-8')
          res.end(notices)
        })
      },
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'licenses.txt', source: notices })
      },
    },
    VitePWA({
      registerType: 'prompt',
      injectRegister: 'script',
      manifest: {
        name: 'InkCard 墨水屏编辑器',
        short_name: 'InkCard',
        lang: 'zh-CN',
        description: '本地编辑六色图片，通过蓝牙更新墨水屏名片',
        start_url: './',
        display: 'standalone',
        theme_color: '#ffffff',
        background_color: '#f3f5f9',
        icons: [192, 512].map((size) => ({
          src: 'icon-' + size + '.png',
          sizes: size + 'x' + size,
          type: 'image/png',
        })),
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globPatterns: ['**/*.{js,html,css,png,svg,txt,webmanifest}'],
        navigateFallback: 'index.html',
      },
    }),
  ],
})
