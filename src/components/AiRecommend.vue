<script setup>
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { api } from '../api'
import { playList } from '../play'
import { showToast } from '../toast'
import SongItem from './SongItem.vue'

const router = useRouter()
const scenes = ref([])
const current = ref({ id: 'default', name: '默认', tagid: null })
const songs = ref([])
const page = ref(1)
const loading = ref(false)
const isEnd = ref(false)
let loadSeq = 0

const canMore = computed(() => songs.value.length > 0 && !isEnd.value)

function merge(list) {
  return [...new Map(list.map((song) => [song.hash, song])).values()]
}

async function load(reset = true, pageNo = 1) {
  const seq = ++loadSeq
  loading.value = true
  const before = songs.value.length
  try {
    let result
    if (current.value.tagid === null) {
      result = await api.aiFreeRecommend(pageNo, 10)
    } else if (current.value.tagid > 0) {
      result = await api.aiFreeSceneSongs(current.value.tagid)
    } else {
      result = await api.aiFreeRadioSongs(current.value.tagid === -1 ? 'normal' : 'small')
    }
    if (seq !== loadSeq) return
    page.value = pageNo
    songs.value = reset ? result.songs : merge([...songs.value, ...result.songs])
    isEnd.value =
      result.isEnd === true || result.songs.length === 0 || (!reset && songs.value.length === before)
  } catch (error) {
    if (seq === loadSeq && !error.offline) showToast(error.message)
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

async function selectScene(scene) {
  current.value = scene
  page.value = 1
  isEnd.value = false
  songs.value = []
  await load()
}

function loadMore() {
  if (loading.value) return
  load(false, current.value.tagid === null ? page.value + 1 : page.value)
}

function play(index) {
  playList(songs.value, index, { queueRefill: refillOptions() })
}

function refillOptions() {
  return {
    aiPage: current.value.tagid === null ? page.value : 1,
    tagid: current.value.tagid,
    radioMode: current.value.tagid === -1 ? 'normal' : 'small',
  }
}

function shuffle(list) {
  const result = [...list]
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

function playAll() {
  if (!songs.value.length) return
  playList(shuffle(songs.value), 0, { queueRefill: refillOptions() })
  router.push('/player')
}

onMounted(() => {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return
  api.aiFreeScenes()
    .then((list) => {
      scenes.value = list
    })
    .catch(() => {
      // 场景加载失败仍可用默认推荐
    })
  load()
})
</script>

<template>
  <section class="section ai-section">
    <div class="section-head">
      <h2>AI 推荐</h2>
      <button v-if="songs.length" @click="playAll">随机播放</button>
    </div>

    <div class="hscroll scene-row">
      <button
        class="chip"
        :class="{ active: current.tagid === null }"
        @click="selectScene({ id: 'default', name: '默认', tagid: null })"
      >
        默认
      </button>
      <button
        v-for="scene in scenes"
        :key="scene.id"
        class="chip"
        :class="{ active: current.id === scene.id }"
        @click="selectScene(scene)"
      >
        {{ scene.name }}
      </button>
    </div>

    <div v-if="loading && !songs.length" class="loading">正在为你选歌…</div>
    <div v-else-if="!songs.length" class="empty">暂无歌曲</div>

    <SongItem
      v-for="(song, i) in songs"
      :key="song.hash"
      :song="song"
      :index="i"
      @play="play(i)"
    />

    <button v-if="canMore" class="load-more" :disabled="loading" @click="loadMore">
      {{ loading ? '加载中…' : current.tagid === null ? '加载更多' : '再听一批' }}
    </button>
  </section>
</template>

<style scoped>
.ai-section {
  margin-top: 18px;
}

.scene-row {
  padding: 4px 0 6px;
}

.chip {
  flex: none;
}

.chip.active {
  background: var(--accent-bg);
  color: var(--accent-text);
}

.load-more {
  display: block;
  width: 100%;
  height: 38px;
  margin-top: 10px;
  border-radius: 999px;
  background: var(--card);
  color: var(--text-2);
  font-size: 12px;
}
</style>
