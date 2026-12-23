import './polyfills.js'
import { createApp } from 'vue'
import { createRouter, createWebHashHistory } from 'vue-router'
import App from './App.vue'
import { initKeyboard } from './keyboard'
import { initOffline } from './offline'
import { initTheme } from './theme'
import { initVersionCheck } from './version'
import { initViewport } from './viewport'
import './style.css'

const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', component: () => import('./views/Discover.vue') },
    { path: '/search', component: () => import('./views/Search.vue') },
    { path: '/mine', component: () => import('./views/Mine.vue') },
    { path: '/list', component: () => import('./views/ListPage.vue') },
    { path: '/player', component: () => import('./views/Player.vue'), meta: { fullscreen: true } },
    { path: '/:pathMatch(.*)*', redirect: '/' },
  ],
  scrollBehavior: (to, from, savedPosition) => savedPosition || { top: 0 },
})

window.addEventListener('error', (event) => {
  console.error('[global-error]', event.error || event.message)
})

window.addEventListener('unhandledrejection', (event) => {
  console.error('[unhandled-rejection]', event.reason)
})

createApp(App).use(router).mount('#app')

initOffline()
initKeyboard()
initTheme()
initViewport()
initVersionCheck()

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}
