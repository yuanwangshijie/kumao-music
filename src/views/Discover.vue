<script setup>
import { onActivated, onDeactivated, onMounted, onUnmounted, ref } from 'vue'
import { useRouter } from 'vue-router'

defineOptions({ name: 'Discover' })
import { api, ensureDevice } from '../api'
import QualitySheet from '../components/QualitySheet.vue'
import AiRecommend from '../components/AiRecommend.vue'
import SongItem from '../components/SongItem.vue'
import { playList } from '../play'
import { showToast } from '../toast'
import { fixImg } from '../utils'

const router = useRouter()
const discover = ref([])
const newSongs = ref([])
const ranks = ref([])
const playlists = ref([])
const loading = ref(true)
const batchLoading = ref(false)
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

async function loadDiscover() {
  batchLoading.value = true
  try {
    discover.value = await api.homeDiscover(8)
  } catch (error) {
    if (!error.offline) showToast(error.message)
  } finally {
    batchLoading.value = false
  }
}

function playDiscover(index) {
  playList(discover.value, index, { queueRefill: { aiPage: 1, tagid: null } })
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
  const [songsResult, ranksResult, playlistsResult] = await Promise.all([
    settle(api.newSongs(10)),
    settle(api.ranks()),
    settle(api.topPlaylists(8)),
  ])
  const results = [
    ['新歌速递', songsResult, (v) => (newSongs.value = v)],
    ['排行榜', ranksResult, (v) => (ranks.value = v.slice(0, 6))],
    ['歌单', playlistsResult, (v) => (playlists.value = v.slice(0, 6))],
  ]
  for (const [label, result, apply] of results) {
    if (result.status === 'fulfilled') apply(result.value)
    else if (!result.reason?.offline) {
      showToast(`${label}加载失败：${result.reason?.message || '请稍后重试'}`)
    }
  }
  loading.value = false
  loadDiscover()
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
      <input v-model="keyword" type="search" enterkeyhint="search" placeholder="搜索歌曲、歌手" />
      <button type="submit">搜索</button>
    </form>

    <AiRecommend />

    <section v-if="discover.length" class="section">
      <div class="section-head">
        <h2>猜你喜欢</h2>
        <button :disabled="batchLoading" @click="loadDiscover">
          {{ batchLoading ? '正在换一批…' : '换一批' }}
        </button>
      </div>
      <section class="discover-grid">
        <div v-for="(song, i) in discover" :key="song.hash" class="grid-card" @click="playDiscover(i)">
          <img v-if="song.cover" class="grid-cover" :src="fixImg(song.cover)" alt="" />
          <div v-else class="grid-cover grid-cover-fallback">♪</div>
          <div class="grid-name">{{ song.name }}</div>
          <div class="grid-singer">{{ song.singer }}</div>
        </div>
      </section>
    </section>

    <section v-if="newSongs.length" class="section">
      <div class="section-head">
        <h2>新歌速递</h2>
        <button @click="playList(newSongs)">播放全部</button>
      </div>
      <SongItem
        v-for="(song, i) in newSongs"
        :key="song.hash"
        :song="song"
        :index="i"
        @play="playList(newSongs, i)"
      />
    </section>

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

    <section v-if="playlists.length" class="section">
      <div class="section-head">
        <h2>推荐歌单</h2>
      </div>
      <div class="hscroll">
        <div v-for="item in playlists" :key="item.id" class="cover-card" @click="openList('playlist', item)">
          <img v-if="item.cover" class="cover" :src="item.cover" alt="" loading="lazy" />
          <div v-else class="cover-fallback">歌</div>
          <div class="title">{{ item.title }}</div>
        </div>
      </div>
    </section>

    <div v-if="loading" class="loading">正在加载…</div>

    <QualitySheet v-model:open="qualityOpen" show-auto-cache />
  </div>
</template>

<style scoped>.offline-banner {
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

.discover-grid {
  display: flex;
  gap: 10px;
  overflow-x: auto;
  padding: 2px 0 4px;
  scrollbar-width: none;
}

.discover-grid::-webkit-scrollbar {
  display: none;
}

.grid-card {
  flex: 0 0 132px;
  padding: 6px;
  border-radius: var(--radius);
  background: var(--card);
}

.grid-card:active {
  background: var(--card-2);
}

.grid-cover {
  width: 100%;
  height: 120px;
  border-radius: 12px;
  object-fit: cover;
  background: var(--card-2);
}

.grid-cover-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-3);
  font-size: 28px;
}

@media (min-width: 760px) {
  .discover-grid {
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 12px;
    overflow: visible;
    padding: 0;
  }

  .grid-card {
    padding: 8px;
  }

  .grid-cover {
    height: 153px;
  }
}

.grid-name {
  margin-top: 8px;
  font-size: 13px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.grid-singer {
  margin-top: 3px;
  color: var(--text-3);
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.section-head button:disabled {
  opacity: 0.5;
}
</style>
