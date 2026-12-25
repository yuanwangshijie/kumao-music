<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { api } from '../api'
import SongItem from '../components/SongItem.vue'
import { playList } from '../play'
import { showToast } from '../toast'

const route = useRoute()
const router = useRouter()
const keyword = ref('')
const searchType = ref('song')
const songs = ref([])
const artists = ref([])
const playlists = ref([])
const page = ref(1)
const total = ref(0)
const loading = ref(false)
const searched = ref(false)
const history = ref([])
const hot = ref([])
const suggestions = ref([])
let suggestTimer = null
let suggestSeq = 0
let searchSeq = 0
let searchAbort = null
let suggestAbort = null

function abortSearch() {
  if (searchAbort) {
    searchAbort.abort()
    searchAbort = null
  }
}

function abortSuggest() {
  if (suggestAbort) {
    suggestAbort.abort()
    suggestAbort = null
  }
}

onMounted(() => {
  try {
    history.value = JSON.parse(localStorage.getItem('kg_search_history') || '[]')
  } catch {
    history.value = []
  }
  if (typeof navigator === 'undefined' || navigator.onLine !== false) {
    api
      .hotSearch()
      .then((list) => (hot.value = list))
      .catch(() => {})
  }
  const initial = String(route.query.keywords || '').trim()
  if (initial) {
    keyword.value = initial
    doSearch()
  }
})

onBeforeUnmount(() => {
  clearTimeout(suggestTimer)
  suggestSeq += 1
  abortSearch()
  abortSuggest()
})

watch(keyword, (value) => {
  clearTimeout(suggestTimer)
  abortSuggest()
  const seq = ++suggestSeq
  const kw = value.trim()
  if (!kw) {
    suggestions.value = []
    return
  }
  suggestTimer = setTimeout(async () => {
    const controller = new AbortController()
    suggestAbort = controller
    try {
      const list = await api.searchSuggest(kw, { signal: controller.signal })
      if (seq === suggestSeq) suggestions.value = list
    } catch {
      if (seq === suggestSeq) suggestions.value = []
    } finally {
      if (suggestAbort === controller) suggestAbort = null
    }
  }, 250)
})

function clearHistory() {
  history.value = []
  localStorage.removeItem('kg_search_history')
}

async function doSearch(reset = true, pageNo = 1) {
  const value = keyword.value.trim()
  if (!value) return
  const type = searchType.value
  abortSearch()
  const controller = new AbortController()
  searchAbort = controller
  const seq = ++searchSeq
  if (reset) {
    page.value = 1
    songs.value = []
    artists.value = []
    playlists.value = []
    total.value = 0
    searched.value = true
    suggestions.value = []
  }
  loading.value = true
  try {
    const options = { signal: controller.signal }
    let result
    if (type === 'playlist') result = await api.searchPlaylists(value, pageNo, options)
    else if (type === 'artist') result = await api.searchArtists(value, pageNo, options)
    else result = await api.search(value, pageNo, options)
    if (seq !== searchSeq) return
    page.value = pageNo
    if (type === 'playlist') {
      playlists.value = pageNo === 1 ? result.playlists : playlists.value.concat(result.playlists)
    } else if (type === 'artist') {
      artists.value = pageNo === 1 ? result.artists : artists.value.concat(result.artists)
    } else {
      songs.value = pageNo === 1 ? result.songs : songs.value.concat(result.songs)
    }
    total.value = result.total
    if (pageNo === 1) {
      history.value = [value, ...history.value.filter((item) => item !== value)].slice(0, 8)
      localStorage.setItem('kg_search_history', JSON.stringify(history.value))
    }
  } catch (error) {
    if (seq === searchSeq && !error.offline && !error.aborted) showToast(error.message)
  } finally {
    if (searchAbort === controller) searchAbort = null
    if (seq === searchSeq) loading.value = false
  }
}

function loadMore() {
  const loaded = loadedCount()
  if (loaded >= total.value || loading.value) return
  doSearch(false, page.value + 1)
}

function loadedCount() {
  if (searchType.value === 'playlist') return playlists.value.length
  if (searchType.value === 'artist') return artists.value.length
  return songs.value.length
}

function switchSearchType(type) {
  if (searchType.value === type) return
  searchType.value = type
  if (keyword.value.trim()) doSearch()
}

function openPlaylist(item) {
  router.push({ path: '/list', query: { type: 'playlist', id: item.id, title: item.title } })
}

function openArtist(item) {
  searchType.value = 'song'
  keyword.value = item.name
  doSearch()
}

function useKeyword(value) {
  keyword.value = value
  doSearch()
}

watch(
  () => route.query.keywords,
  (value) => {
    const kw = String(value || '').trim()
    if (kw && kw !== keyword.value) {
      keyword.value = kw
      doSearch()
    }
  }
)
</script>

<template>
  <div class="page">
    <div class="back-bar">
      <button class="icon-btn" aria-label="返回" @click="router.back()">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="m15 5-7 7 7 7" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <h2>搜索</h2>
    </div>

    <form class="search-bar" @submit.prevent="doSearch()">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
        <circle cx="11" cy="11" r="7" />
        <path d="m16.5 16.5 4 4" stroke-linecap="round" />
      </svg>
      <input v-model="keyword" type="search" enterkeyhint="search" placeholder="搜索歌曲、歌手或歌单" />
      <button type="submit">搜索</button>
    </form>

    <div class="search-tabs">
      <button :class="{ active: searchType === 'song' }" @click="switchSearchType('song')">单曲</button>
      <button :class="{ active: searchType === 'artist' }" @click="switchSearchType('artist')">歌手</button>
      <button :class="{ active: searchType === 'playlist' }" @click="switchSearchType('playlist')">歌单</button>
    </div>

    <section v-if="suggestions.length" class="section">
      <div class="suggestion-list">
        <button v-for="item in suggestions" :key="item" class="suggestion-item" @click="useKeyword(item)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
            <circle cx="11" cy="11" r="7" />
            <path d="m16.5 16.5 4 4" stroke-linecap="round" />
          </svg>
          <span>{{ item }}</span>
        </button>
      </div>
    </section>

    <section v-if="!searched && history.length" class="section">
      <div class="section-head">
        <h2>搜索历史</h2>
        <button class="clear-history" @click="clearHistory">清空</button>
      </div>
      <div class="chip-row">
        <button v-for="item in history" :key="item" class="chip" @click="useKeyword(item)">{{ item }}</button>
      </div>
    </section>

    <section v-if="!searched && hot.length" class="section">
      <div class="section-head"><h2>热门搜索</h2></div>
      <div class="chip-row">
        <button v-for="item in hot" :key="item" class="chip" @click="useKeyword(item)">{{ item }}</button>
      </div>
    </section>

    <section v-if="searched" class="section">
      <div class="section-head">
        <h2>
          {{ searchType === 'playlist' ? '歌单结果' : searchType === 'artist' ? '歌手结果' : '单曲结果' }}
        </h2>
        <span v-if="total" class="total">
          共 {{ total }} {{ searchType === 'playlist' ? '个' : searchType === 'artist' ? '位' : '首' }}
        </span>
      </div>
      <template v-if="searchType === 'playlist'">
        <button
          v-for="item in playlists"
          :key="item.id"
          class="playlist-result"
          @click="openPlaylist(item)"
        >
          <img v-if="item.cover" :src="item.cover" alt="" loading="lazy" />
          <span v-else class="playlist-cover-fallback">歌</span>
          <span class="playlist-result-info">
            <strong>{{ item.title }}</strong>
            <small>{{ item.nickname }} · {{ item.count }} 首</small>
          </span>
        </button>
        <div v-if="!loading && !playlists.length" class="empty">没有找到相关歌单</div>
      </template>
      <template v-else-if="searchType === 'artist'">
        <button
          v-for="item in artists"
          :key="item.id"
          class="playlist-result artist-result"
          @click="openArtist(item)"
        >
          <img v-if="item.avatar" :src="item.avatar" alt="" loading="lazy" />
          <span v-else class="playlist-cover-fallback">唱</span>
          <span class="playlist-result-info">
            <strong>{{ item.name }}</strong>
            <small>{{ item.count }} 首歌曲</small>
          </span>
        </button>
        <div v-if="!loading && !artists.length" class="empty">没有找到相关歌手</div>
      </template>
      <template v-else>
        <SongItem v-for="(song, i) in songs" :key="song.hash" :song="song" :index="i" @play="playList(songs, i)" />
        <div v-if="!loading && !songs.length" class="empty">没有找到相关歌曲</div>
      </template>
      <div v-if="loading" class="loading">正在搜索…</div>
      <button
        v-if="loadedCount() && loadedCount() < total"
        class="load-more"
        :disabled="loading"
        @click="loadMore"
      >
        加载更多
      </button>
    </section>
  </div>
</template>

<style scoped>
.search-tabs {
  display: flex;
  margin: 12px 0;
  padding: 4px;
  border-radius: 999px;
  background: var(--card);
}

.search-tabs button {
  flex: 1;
  height: 34px;
  border-radius: 999px;
  color: var(--text-3);
  font-size: 13px;
}

.search-tabs button + button {
  margin-left: 4px;
}

.search-tabs button.active {
  background: var(--card-2);
  color: var(--text);
  font-weight: 600;
}

.playlist-result {
  display: flex;
  align-items: center;
  width: 100%;
  padding: 8px 0;
  color: var(--text);
  text-align: left;
}

.playlist-result > * + * {
  margin-left: 12px;
}

.playlist-result img,
.playlist-cover-fallback {
  width: 56px;
  height: 56px;
  border-radius: 10px;
  object-fit: cover;
  background: var(--card-2);
  flex: none;
}

.artist-result img,
.artist-result .playlist-cover-fallback {
  border-radius: 50%;
}

.playlist-cover-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--text-3);
  font-size: 20px;
}

.playlist-result-info {
  flex: 1;
  min-width: 0;
}

.playlist-result-info strong,
.playlist-result-info small {
  display: block;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.playlist-result-info strong {
  font-size: 14px;
}

.playlist-result-info small {
  margin-top: 5px;
  color: var(--text-3);
  font-size: 11px;
}

.clear-history {
  color: var(--text-3);
  font-size: 12px;
}

.suggestion-list {
  padding: 2px 14px;
  border-radius: var(--radius);
  background: var(--card);
}

.suggestion-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 12px 0;
  border-bottom: 1px solid var(--line);
  color: var(--text-2);
  font-size: 14px;
  text-align: left;
}

.suggestion-item:last-child {
  border-bottom: 0;
}

.suggestion-item svg {
  width: 15px;
  height: 15px;
  color: var(--text-3);
  flex: none;
}

.search-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 44px;
  padding: 0 6px 0 14px;
  border-radius: 999px;
  background: var(--card);
}

.search-bar svg {
  width: 18px;
  height: 18px;
  color: var(--text-3);
  flex: none;
}

.search-bar input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  color: var(--text);
  font-size: 14px;
}

.search-bar input::placeholder {
  color: var(--text-3);
}

.search-bar button {
  height: 34px;
  padding: 0 15px;
  border-radius: 999px;
  background: var(--card-2);
  color: var(--text);
  font-size: 13px;
  flex: none;
}

.total {
  color: var(--text-3);
  font-size: 12px;
}

.load-more {
  display: block;
  width: 100%;
  height: 40px;
  margin-top: 12px;
  border-radius: 999px;
  background: var(--card);
  color: var(--text-2);
  font-size: 13px;
}
</style>
