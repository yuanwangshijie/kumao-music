import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import legacy from '@vitejs/plugin-legacy'

const buildVersion = String(Date.now())
const apiTarget = process.env.API_PROXY_TARGET || 'http://127.0.0.1:3000'
const mediaTarget = process.env.MEDIA_PROXY_TARGET || 'http://127.0.0.1:3001'

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(buildVersion),
  },
  plugins: [
    vue(),
    legacy({
      targets: ['chrome >= 49', 'android >= 4.4', 'safari >= 10'],
      renderLegacyChunks: true,
      polyfills: true,
    }),
    {
      name: 'emit-version-json',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'version.json',
          source: JSON.stringify({ version: buildVersion }),
        })
      },
    },
  ],
  build: {
    cssTarget: 'chrome49',
  },
  server: {
    host: true,
    proxy: {
      '/api': {
        target: apiTarget,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
      '/media': {
        target: mediaTarget,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/media/, ''),
      },
    },
  },
})
