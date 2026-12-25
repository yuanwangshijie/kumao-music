<script setup>
import { onActivated, onDeactivated, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'

defineOptions({ name: 'Discover' })
import { api, ensureDevice } from '../api'
import AiRecommend from '../components/AiRecommend.vue'
import QualitySheet from '../components/QualitySheet.vue'
import { showToast } from '../toast'

const router = useRouter()
const ranks = ref([])
const loading = ref(true)
const keyword = ref('')
const qualityOpen = ref(false)
const offline = ref(typeof navigator !== 'undefined' && navigator.onLine === false)
let listScroll = 0

function handleOnline() {
  offline.value = false
}

function handleOffline() {
  offline.value = true
}

onMounted(() => {
  window.addEventListener('online', handleOnline)
  window.addEventListener('offline', handleOffline)
})

onUnmounted(() => {
  window.removeEventListener('online', handleOnline)
  window.removeEventListener('offline', handleOffline)
})

onDeactivated(() => {
  listScroll = document.querySelector('.shell')?.scrollTop || 0
})

onActivated(() => {
  const shell = document.querySelector('.shell')
  if (shell) shell.scrollTop = listScroll
})

function goSearch() {
  const value = keyword.value.trim()
  if (!value) return
  router.push({ path: '/search', query: { keywords: value } })
}

function openList(type, item) {
  router.push({ path: '/list', query: { type, id: item.id, title: item.title } })
}

onMounted(async () => {
  await ensureDevice()
  const settle = (promise) =>
    promise.then(
      (value) => ({ status: 'fulfilled', value }),
      (reason) => ({ status: 'rejected', reason })
    )
  const result = await settle(api.ranks())
  if (result.status === 'fulfilled') {
    ranks.value = result.value.slice(0, 6)
  } else if (!result.reason?.offline) {
    showToast(`排行榜加载失败：${result.reason?.message || '请稍后重试'}`)
  }
  loading.value = false
})
</script>

<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1>发现</h1>
        <p>根据你的口味推荐</p>
      </div>
      <button class="quality-btn" aria-label="音质设置" @click="qualityOpen = true">音质</button>
    </header>

    <div v-if="offline" class="offline-banner">
      <span>当前离线，仅可播放已缓存的歌曲</span>
      <button @click="router.push('/mine')">离线音乐</button>
    </div>

    <form class="search-entry" @submit.prevent="goSearch">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <circle cx="11" cy="11" r="7" />
        <path d="m16.5 16.5 4 4" stroke-linecap="round" />
      </svg>
      <input v-model="keyword" type="search" enterkeyhint="search" placeholder="搜索歌曲、歌手或歌单" />
      <button type="submit">搜索</button>
    </form>

    <AiRecommend />

    <section v-if="ranks.length" class="section">
      <div class="section-head">
        <h2>排行榜</h2>
      </div>
      <div class="hscroll">
        <div v-for="rank in ranks" :key="rank.id" class="cover-card" @click="openList('rank', rank)">
          <img v-if="rank.cover" class="cover" :src="rank.cover" alt="" loading="lazy" />
          <div v-else class="cover-fallback">榜</div>
          <div class="title">{{ rank.title }}</div>
        </div>
      </div>
    </section>

    <div v-if="loading" class="loading">正在加载…</div>

    <QualitySheet v-model:open="qualityOpen" show-auto-cache />
  </div>
</template>

<style scoped>
.offline-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 12px;
  padding: 10px 12px;
  border-radius: 12px;
  background: rgba(255, 180, 60, 0.14);
  color: #ffc46b;
  font-size: 12px;
}

.offline-banner button {
  flex: none;
  padding: 5px 10px;
  border-radius: 999px;
  background: rgba(255, 196, 107, 0.18);
  color: #ffc46b;
  font-size: 11px;
}

.quality-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 34px;
  padding: 0 14px;
  border-radius: 999px;
  background: var(--card);
  color: var(--text-2);
  font-size: 12px;
  font-weight: 500;
  flex: none;
}

.search-entry {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 44px;
  margin-bottom: 14px;
  padding: 0 6px 0 14px;
  border-radius: 999px;
  background: var(--glass-bg);
  -webkit-backdrop-filter: var(--glass-blur);
  backdrop-filter: var(--glass-blur);
  border: 1px solid var(--glass-border);
}

.search-entry svg {
  width: 18px;
  height: 18px;
  color: var(--text-3);
  flex: none;
}

.search-entry input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font-size: 14px;
}

.search-entry input::placeholder {
  color: var(--text-3);
}

.search-entry button {
  height: 32px;
  padding: 0 14px;
  border-radius: 999px;
  background: var(--card-2);
  color: var(--text);
  font-size: 12px;
  flex: none;
}

.section-head button:disabled {
  opacity: 0.5;
}
</style>
