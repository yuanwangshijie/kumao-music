<script setup>
import { onMounted, ref } from 'vue'
import { api } from '../api'
import { playList } from '../play'
import { showToast } from '../toast'
import SongItem from './SongItem.vue'

const scenes = ref([])
const current = ref({ id: 'default', name: '默认', tagid: null })
const songs = ref([])
const page = ref(1)
const radioCurMark = ref('')
const loading = ref(false)
let loadSeq = 0

async function load(nextBatch = false) {
  const seq = ++loadSeq
  loading.value = true
  try {
    let result
    let pageNo = 1
    if (current.value.tagid === null) {
      pageNo = nextBatch ? page.value + 1 : 1
      result = await api.aiFreeRecommend(pageNo, 5)
    } else if (current.value.tagid > 0) {
      result = await api.aiFreeSceneSongs(current.value.tagid, 5)
    } else {
      result = await api.aiFreeRadioSongs(current.value.tagid === -1 ? 'normal' : 'small')
    }
    if (seq !== loadSeq) return
    page.value = pageNo
    songs.value = result.songs
    radioCurMark.value = current.value.tagid < 0 ? result.curMark || '' : ''
  } catch (error) {
    if (seq === loadSeq && !error.offline) showToast(error.message)
  } finally {
    if (seq === loadSeq) loading.value = false
  }
}

async function selectScene(scene) {
  current.value = scene
  songs.value = []
  await load()
}

function play(index) {
  playList(songs.value, index, { queueRefill: refillOptions() })
}

function refillOptions() {
  return {
    aiPage: page.value,
    tagid: current.value.tagid,
    radioMode: current.value.tagid === -1 ? 'normal' : 'small',
    radioCurMark: radioCurMark.value,
  }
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
      <button v-if="songs.length" :disabled="loading" @click="load(true)">
        {{ loading ? '正在换一批…' : '换一批' }}
      </button>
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
</style>
