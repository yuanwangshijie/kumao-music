<script setup>
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { settings } from '../api'
import { isLiked, toggleLike } from '../likes'
import { cacheSong, isCached, isCaching } from '../offline'
import { cycleRate, next, player, prev, seek, sleep, toggle, toggleMode } from '../play'
import { showToast } from '../toast'
import { fixImg, fmtDuration } from '../utils'
import { useLyricScrub } from '../composables/useLyricScrub'
import CommentSheet from '../components/player/CommentSheet.vue'
import QueueSheet from '../components/player/QueueSheet.vue'
import SleepSheet from '../components/player/SleepSheet.vue'
import QualitySheet from '../components/QualitySheet.vue'

const router = useRouter()
const lyricBox = ref(null)
const playerEl = ref(null)
const {
  fullLyric,
  scrubbing,
  scrubPending,
  scrubVisible,
  scrubTime,
  previewLyricIndex,
  activeLyricIndex,
  scrubLabel,
  setFullLyric,
  onLyricSurfaceClick,
  consumeClickAfterDrag,
  onLyricPointerDown,
  onLyricPointerMove,
  finishLyricPointer,
  onLyricTouchStart,
  onLyricTouchMove,
  finishLyricTouch,
  confirmScrub,
} = useLyricScrub(lyricBox)
let dragStart = null
let dragging = false
let dragDelta = 0
let dragTimer = null
let suppressPlayerClickUntil = 0

watch(
  () => Boolean(player.current),
  (hasCurrent) => {
    if (!hasCurrent) router.replace('/')
  }
)

function onTouchStart(event) {
  if (event.touches.length !== 1) return
  const target = event.target
  if (
    target &&
    target.closest &&
    target.closest('.lyrics, .progress-wrap, .controls, .bottom-actions, .comment-mask, button, input')
  ) {
    dragStart = null
    return
  }
  const touch = event.touches[0]
  dragStart = { x: touch.clientX, y: touch.clientY, time: Date.now() }
  dragging = false
  dragDelta = 0
}

function onTouchMove(event) {
  if (!dragStart) return
  const touch = event.touches[0]
  const dy = touch.clientY - dragStart.y
  const dx = touch.clientX - dragStart.x
  if (!dragging) {
    if (dy > 8 && Math.abs(dy) > Math.abs(dx)) dragging = true
    else if (Math.abs(dx) > 10) {
      dragStart = null
      return
    } else return
  }
  if (event.cancelable) event.preventDefault()
  dragDelta = Math.max(0, dy)
  const el = playerEl.value
  if (el) {
    el.style.transition = 'none'
    el.style.transform = `translateY(${dragDelta * 0.92}px)`
    el.style.borderRadius = `${Math.min(22, dragDelta * 0.08)}px ${Math.min(22, dragDelta * 0.08)}px 0 0`
  }
}

function settleDrag(close) {
  const el = playerEl.value
  if (!el) return
  el.style.transition = 'transform 0.2s cubic-bezier(0.32, 0.72, 0, 1), border-radius 0.2s ease'
  clearTimeout(dragTimer)
  if (close) {
    el.style.transform = 'translateY(100%)'
    el.style.borderRadius = '22px 22px 0 0'
    dragTimer = setTimeout(() => {
      if (window.history.length > 1) router.back()
      else router.push('/')
    }, 200)
  } else {
    el.style.transform = 'translateY(0)'
    el.style.borderRadius = '0'
    dragTimer = setTimeout(() => {
      if (el && !dragging) el.style.transition = ''
    }, 220)
  }
}

function onTouchEnd() {
  if (!dragging) {
    dragStart = null
    return
  }
  const elapsed = Math.max(1, Date.now() - (dragStart?.time || Date.now()))
  const velocity = dragDelta / elapsed
  const close = !fullLyric.value && (dragDelta > 140 || (dragDelta > 90 && velocity > 0.55))
  suppressPlayerClickUntil = Date.now() + 400
  dragging = false
  dragStart = null
  dragDelta = 0
  settleDrag(close)
}

function onTouchCancel() {
  if (!dragging) {
    dragStart = null
    return
  }
  suppressPlayerClickUntil = Date.now() + 400
  dragging = false
  dragStart = null
  dragDelta = 0
  settleDrag(false)
}

function onFullLyricPlayerClick(event) {
  if (!fullLyric.value || Date.now() < suppressPlayerClickUntil) return
  const target = event.target
  if (target?.closest?.('.lyrics, button, input')) return
  if (consumeClickAfterDrag()) return
  setFullLyric(false)
}

onMounted(() => {
  document.body.style.overflow = 'hidden'
})

onUnmounted(() => {
  document.body.style.overflow = ''
  clearTimeout(dragTimer)
})

const progress = computed(() =>
  player.duration ? Math.min((player.currentTime / player.duration) * 100, 100) : 0
)
const currentText = computed(() => fmtDuration((player.currentTime || 0) * 1000))
const durationText = computed(() => fmtDuration((player.duration || 0) * 1000))
const modeLabel = computed(
  () => ({ list: '列表循环', single: '单曲循环', shuffle: '随机播放' }[player.mode] || '播放模式')
)
const cached = computed(() => (player.current ? isCached(player.current.hash) : false))
const caching = computed(() => (player.current ? isCaching(player.current.hash) : false))
const liked = computed(() => (player.current ? isLiked(player.current.hash) : false))
const qualityShort = computed(() =>
  settings.quality === 'flac' ? 'SQ' : String(settings.quality || 128)
)
const queueOpen = ref(false)
const sleepOpen = ref(false)
const qualityOpen = ref(false)
const sleepLeft = computed(() => {
  if (!sleep.until) return 0
  return Math.max(1, Math.round((sleep.until - sleep.now) / 60000))
})

function toggleCache() {
  if (!player.current) return
  if (cached.value) {
    showToast('已缓存到本地')
    return
  }
  if (caching.value) {
    showToast('正在缓存中…')
    return
  }
  cacheSong(player.current)
}

function onSeek(event) {
  seek(Number(event.target.value))
}

function back() {
  router.back()
}

const commentsOpen = ref(false)
</script>

<template>
  <div
    v-if="player.current"
    ref="playerEl"
    class="player"
    :class="{ 'lyric-full': fullLyric }"
    @touchstart="onTouchStart"
    @touchmove="onTouchMove"
    @touchend="onTouchEnd"
    @touchcancel="onTouchCancel"
    @click="onFullLyricPlayerClick"
  >
    <div
      class="player-bg"
      :style="{ backgroundImage: player.current.cover ? `url(${fixImg(player.current.cover)})` : 'none' }"
    ></div>
    <div class="player-mask"></div>

    <header class="player-top">
      <button class="icon-btn" aria-label="返回" @click="back">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="m6 9 6 6 6-6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <span class="player-top-title">正在播放</span>
      <button class="icon-btn" aria-label="播放队列" @click="queueOpen = true">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
          <path d="M4 6h16M4 12h16M4 18h10" stroke-linecap="round" />
        </svg>
      </button>
    </header>
    <div class="drag-handle" aria-hidden="true"></div>

    <div class="art-wrap">
      <div
        class="art"
        :class="{ paused: !player.playing }"
        role="button"
        aria-label="全屏歌词"
        @click="setFullLyric(true)"
      >
        <img v-if="player.current.cover" :src="fixImg(player.current.cover)" alt="" />
        <div v-else class="art-fallback">♪</div>
      </div>
    </div>

    <div class="song-title" @click="setFullLyric(true)">{{ player.current.name }}</div>
    <div class="song-sub" @click="setFullLyric(true)">
      {{ player.current.singer }}<template v-if="player.current.album"> · {{ player.current.album }}</template>
    </div>

    <div class="lyrics-wrap">
      <div
        ref="lyricBox"
        class="lyrics"
        @click="onLyricSurfaceClick"
        @pointerdown="onLyricPointerDown"
        @pointermove="onLyricPointerMove"
        @pointerup="finishLyricPointer"
        @pointercancel="finishLyricPointer"
        @touchstart="onLyricTouchStart"
        @touchmove="onLyricTouchMove"
        @touchend="finishLyricTouch"
        @touchcancel="finishLyricTouch"
      >
        <div v-if="fullLyric && player.lyric.length" class="lyric-spacer" aria-hidden="true"></div>
        <p v-if="!player.lyric.length" class="lyric-empty">暂无歌词</p>
        <p
          v-for="(line, i) in player.lyric"
          :key="i"
          :data-index="i"
          class="lyric-line"
          :class="{ active: i === activeLyricIndex, preview: scrubVisible && i === previewLyricIndex }"
        >
          {{ line.text }}
        </p>
        <div v-if="fullLyric && player.lyric.length" class="lyric-spacer" aria-hidden="true"></div>
      </div>

      <div v-if="fullLyric && scrubVisible" class="scrub-indicator">
        <div class="scrub-line">
          <span class="scrub-tag">从这开始 {{ scrubLabel }}</span>
        </div>
        <button
          class="scrub-play"
          aria-label="从这里播放"
          @pointerdown.stop
          @click.stop="confirmScrub"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
            <path d="M8 5.5v13l10-6.5z" />
          </svg>
        </button>
      </div>
    </div>

    <button
      v-if="fullLyric"
      class="icon-btn lyric-close"
      aria-label="退出全屏歌词"
      @click="setFullLyric(false)"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <path d="m6 9 6 6 6-6" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
    </button>

    <div class="progress-wrap">
      <input
        class="progress"
        type="range"
        min="0"
        :max="player.duration || 0"
        step="0.1"
        :value="player.currentTime"
        :style="{ '--p': progress + '%' }"
        @input="onSeek"
      />
      <div class="time-row"><span>{{ currentText }}</span><span>{{ durationText }}</span></div>
    </div>

    <div class="controls">
      <button class="ctrl" aria-label="上一首" @click="prev">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor">
          <path d="M18 5.5v13l-9-6.5zM6 5h2v14H6z" />
        </svg>
      </button>
      <button class="play-btn" :aria-label="player.playing ? '暂停' : '播放'" @click="toggle">
        <svg v-if="player.playing" width="30" height="30" viewBox="0 0 24 24" fill="currentColor">
          <rect x="6" y="5" width="4" height="14" rx="1" />
          <rect x="14" y="5" width="4" height="14" rx="1" />
        </svg>
        <svg v-else width="30" height="30" viewBox="0 0 24 24" fill="currentColor">
          <path d="M8 5.5v13l11-6.5z" />
        </svg>
      </button>
      <button class="ctrl" aria-label="下一首" @click="next">
        <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor">
          <path d="M6 5.5v13l9-6.5zM17 5h2v14h-2z" />
        </svg>
      </button>
    </div>

    <div class="bottom-row">
      <button class="mode-btn" :aria-label="modeLabel" @click="toggleMode">
        <svg v-if="player.mode === 'list'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
          <path d="M17 3l3 3-3 3" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M4 11V9a3 3 0 0 1 3-3h13" stroke-linecap="round" />
          <path d="M7 21l-3-3 3-3" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M20 13v2a3 3 0 0 1-3 3H4" stroke-linecap="round" />
        </svg>
        <svg v-else-if="player.mode === 'single'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
          <path d="M17 3l3 3-3 3" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M4 11V9a3 3 0 0 1 3-3h13" stroke-linecap="round" />
          <path d="M7 21l-3-3 3-3" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M20 13v2a3 3 0 0 1-3 3H4" stroke-linecap="round" />
          <path d="M11 9.5 12 9v6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
          <path d="M4 7h3l10 10h3" stroke-linecap="round" stroke-linejoin="round" />
          <path d="M4 17h3L17 7h3" stroke-linecap="round" stroke-linejoin="round" />
          <path d="m18 4 3 3-3 3" stroke-linecap="round" stroke-linejoin="round" />
          <path d="m18 14 3 3-3 3" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <span>{{ modeLabel }}</span>
      </button>
      <div class="bottom-actions">
        <button
          :class="{ liked }"
          :aria-label="liked ? '取消喜欢' : '喜欢'"
          @click="toggleLike(player.current)"
        >
          <svg viewBox="0 0 24 24" :fill="liked ? 'currentColor' : 'none'" stroke="currentColor" stroke-width="1.8">
            <path d="M12 20.3 4.6 13a4.7 4.7 0 0 1 6.6-6.7l.8.8.8-.8A4.7 4.7 0 1 1 19.4 13z" />
          </svg>
        </button>
        <button aria-label="评论" @click="commentsOpen = true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
            <path d="M21 12a8 8 0 0 1-11.6 7.1L4 21l1.9-5.4A8 8 0 1 1 21 12z" stroke-linejoin="round" />
          </svg>
        </button>
        <button :aria-label="cached ? '已缓存' : '缓存到本地'" @click="toggleCache">
          <svg v-if="cached" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
            <circle cx="12" cy="12" r="8.5" />
            <path d="m8.5 12.2 2.4 2.4 4.6-4.8" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          <svg v-else viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
            <path d="M12 4v10m0 0-4-4m4 4 4-4M5 19h14" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
        <button :class="{ active: qualityOpen }" :aria-label="`音质设置，当前${qualityShort}`" @click="qualityOpen = true">
          <span class="quality-short">音质</span>
        </button>
        <button :aria-label="`播放速度 ${player.rate}x`" @click="cycleRate">
          <span class="quality-short">{{ player.rate }}x</span>
        </button>
        <button :class="{ active: sleepLeft > 0 }" aria-label="睡眠定时器" @click="sleepOpen = true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
            <circle cx="12" cy="12" r="8.5" />
            <path d="M12 7.5V12l3 2" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
        </button>
      </div>
    </div>



    <CommentSheet v-model:open="commentsOpen" />
    <QueueSheet v-model:open="queueOpen" />
    <SleepSheet v-model:open="sleepOpen" />
    <QualitySheet v-model:open="qualityOpen" />
  </div>

  <div v-else class="page full">
    <div class="back-bar">
      <button class="icon-btn" aria-label="返回" @click="back">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
          <path d="m15 5-7 7 7 7" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
      </button>
      <h2>正在播放</h2>
    </div>
    <div class="empty">还没有播放中的歌曲</div>
  </div>
</template>

<style scoped>
html[data-theme='light'] .player-bg {
  opacity: 0.22;
}

html[data-theme='light'] .player-mask {
  background: linear-gradient(
    180deg,
    rgba(245, 247, 251, 0.4),
    rgba(245, 247, 251, 0.93) 62%,
    #f5f7fb
  );
}

html[data-theme='light'] .progress {
  background: linear-gradient(
    to right,
    var(--primary) var(--p, 0%),
    rgba(15, 23, 42, 0.14) var(--p, 0%)
  );
}

html[data-theme='light'] .progress::-webkit-slider-thumb {
  background: var(--primary);
}

html[data-theme='light'] .progress::-moz-range-thumb {
  background: var(--primary);
}

html[data-theme='light'] .play-btn {
  background: var(--primary);
  color: #fff;
  box-shadow: 0 10px 30px rgba(59, 124, 255, 0.35);
}

html[data-theme='light'] .ctrl:active {
  background: rgba(15, 23, 42, 0.06);
}

html[data-theme='light'] .art {
  box-shadow: 0 20px 60px rgba(15, 23, 42, 0.18);
}

.player {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  padding: calc(12px + var(--safe-top)) 22px calc(16px + var(--safe-bottom));
  overflow: hidden;
  animation: player-in 0.22s cubic-bezier(0.32, 0.72, 0, 1);
}

@keyframes player-in {
  from {
    transform: translateY(100%);
  }

to {
    transform: translateY(0);
  }

}

.player-bg {
  position: absolute;
  top: -40px;
  right: -40px;
  bottom: -40px;
  left: -40px;
  inset: -40px;
  background-size: cover;
  background-position: center;
  -webkit-filter: blur(60px);
  filter: blur(60px);
  opacity: 0.4;
  transform: scale(1.15);
}

.player-mask {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  inset: 0;
  background: linear-gradient(180deg, rgba(12, 13, 18, 0.35), rgba(12, 13, 18, 0.92) 62%, #0c0d12);
}

.player-top,
.drag-handle,
.art-wrap,
.song-title,
.song-sub,
.progress-wrap,
.controls,
.bottom-row {
  position: relative;
  z-index: 1;
  flex: none;
}

.player-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.drag-handle {
  position: relative;
  z-index: 1;
  width: 40px;
  height: 5px;
  border-radius: 999px;
  margin: 4px auto 2px;
  background: var(--glass-border);
  flex: none;
}

.player-top-title {
  color: var(--text-2);
  font-size: 12px;
  letter-spacing: 1px;
}

.top-spacer {
  width: 38px;
  flex: none;
}

.art-wrap {
  display: flex;
  justify-content: center;
  margin-top: 18px;
}

.art {
  width: 58vw;
  height: 58vw;
  max-width: 230px;
  max-height: 230px;
  width: min(58vw, 230px, 38vh);
  height: min(58vw, 230px, 38vh);
  border-radius: 50%;
  overflow: hidden;
  background: var(--card-2);
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.55);
  animation: spin 26s linear infinite;
}

.art.paused {
  animation-play-state: paused;
}

.art img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.art-fallback {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
  color: var(--text-3);
  font-size: 46px;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }

}

.song-title {
  margin-top: 18px;
  text-align: center;
  font-size: 19px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.song-sub {
  margin-top: 6px;
  text-align: center;
  color: var(--text-3);
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.lyrics-wrap {
  position: relative;
  flex: 1 1 96px;
  min-height: 96px;
  margin-top: 12px;
  display: flex;
  flex-direction: column;
}

.lyrics {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  text-align: center;
  scrollbar-width: none;
  -webkit-mask-image: linear-gradient(180deg, transparent, #000 16%, #000 84%, transparent);
  mask-image: linear-gradient(180deg, transparent, #000 16%, #000 84%, transparent);
}

.lyrics::-webkit-scrollbar {
  display: none;
}

.player.lyric-full {
  padding: calc(8px + var(--safe-top)) calc(16px + var(--safe-right))
    calc(8px + var(--safe-bottom)) calc(16px + var(--safe-left));
}

.player.lyric-full .player-top,
.player.lyric-full .drag-handle,
.player.lyric-full .art-wrap,
.player.lyric-full .song-title,
.player.lyric-full .song-sub,
.player.lyric-full .progress-wrap,
.player.lyric-full .controls,
.player.lyric-full .bottom-row,
.player.lyric-full .bottom-actions {
  display: none;
}

.player.lyric-full .lyrics-wrap {
  margin: 0;
}

.player.lyric-full .lyrics {
  margin-top: 0;
  mask-image: none;
  -webkit-mask-image: none;
  touch-action: none;
}

.lyric-spacer {
  height: calc((var(--app-height, 100vh) - 16px - var(--safe-top) - var(--safe-bottom)) / 2 - 22px);
  pointer-events: none;
}

.player.lyric-full .lyric-line {
  padding: 9px 4px;
  font-size: 18px;
}

.player.lyric-full .lyric-line.active {
  font-size: 21px;
  transform: none;
}

.player.lyric-full .lyric-empty {
  margin-top: calc(var(--app-height, 100vh) * 0.36);
  font-size: 15px;
  pointer-events: none;
}

.scrub-indicator {
  position: absolute;
  left: 0;
  right: 0;
  top: calc(50% + 24px);
  z-index: 4;
  display: flex;
  align-items: center;
  gap: 10px;
  transform: translateY(-50%);
  pointer-events: none;
}

.scrub-line {
  position: relative;
  flex: 1;
  height: 2px;
  border-radius: 2px;
  background: linear-gradient(to right, var(--primary), var(--line-strong));
  box-shadow: 0 0 10px rgba(76, 141, 255, 0.35);
}

.scrub-tag {
  position: absolute;
  left: 0;
  top: 8px;
  color: var(--primary);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.5);
}

.scrub-play {
  pointer-events: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  background: var(--primary);
  color: #fff;
  flex: none;
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
}

.scrub-play:active {
  transform: scale(0.92);
}

.player.lyric-full .lyric-line.preview {
  color: var(--primary);
  font-size: 21px;
  font-weight: 600;
  text-shadow: 0 0 12px rgba(76, 141, 255, 0.35);
}

.lyric-close {
  position: absolute;
  top: calc(14px + var(--safe-top));
  left: calc(22px + var(--safe-left));
  z-index: 5;
}

.lyric-line {
  margin: 0;
  padding: 7px 0;
  color: var(--text-3);
  font-size: 14px;
  line-height: 1.5;
  overflow-wrap: anywhere;
  word-break: break-word;
  transition: color 0.2s, transform 0.2s;
}

.lyric-line.active {
  color: var(--text);
  font-size: 16px;
  font-weight: 600;
  transform: scale(1.02);
}

.lyric-empty {
  margin-top: 30px;
  color: var(--text-3);
  font-size: 13px;
  pointer-events: none;
}

.progress-wrap {
  margin-top: 10px;
}

.progress {
  width: 100%;
  height: 4px;
  margin: 0;
  appearance: none;
  border-radius: 2px;
  outline: none;
  background: linear-gradient(
    to right,
    var(--primary) var(--p, 0%),
    rgba(255, 255, 255, 0.16) var(--p, 0%)
  );
}

.progress::-webkit-slider-thumb {
  appearance: none;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 0 8px rgba(0, 0, 0, 0.4);
}

.progress::-moz-range-thumb {
  width: 12px;
  height: 12px;
  border: 0;
  border-radius: 50%;
  background: #fff;
}

.time-row {
  display: flex;
  justify-content: space-between;
  margin-top: 6px;
  color: var(--text-3);
  font-size: 11px;
}

.controls {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 28px;
  margin-top: 12px;
}

.ctrl {
  width: 44px;
  height: 44px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  color: var(--text-2);
}

.ctrl:active {
  background: var(--press-bg);
}

.play-btn {
  width: 60px;
  height: 60px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: #fff;
  color: #12141b;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
}

.play-btn:active {
  transform: scale(0.95);
}

.bottom-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 8px;
}

.bottom-row button {
  width: 36px;
  height: 36px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  color: var(--text-2);
}

.bottom-row button:active {
  background: var(--press-bg);
}

.bottom-row svg {
  width: 20px;
  height: 20px;
}

.bottom-row button.mode-btn {
  width: auto;
  min-width: 76px;
  padding: 0 9px;
  border-radius: 999px;
  background: var(--card);
}

.mode-btn span {
  margin-left: 5px;
  font-size: 11px;
  white-space: nowrap;
}

.bottom-actions {
  display: flex;
  align-items: center;
  gap: 2px;
}

.bottom-actions button.liked {
  color: var(--danger-text);
}

.quality-short {
  font-size: 10px;
  font-weight: 600;
  letter-spacing: -0.3px;
}

.bottom-actions button.active {
  color: var(--primary);
}

@media (max-height: 760px) {
  .player {
    padding: calc(8px + var(--safe-top)) 18px calc(16px + var(--safe-bottom));
  }

  .player-top .icon-btn,
  .top-spacer {
    width: 34px;
    height: 34px;
  }

  .drag-handle {
    width: 32px;
    height: 4px;
    margin: 2px auto 0;
  }

  .art-wrap {
    margin-top: 6px;
  }

  .art {
    width: 34vh;
    height: 34vh;
    max-width: 180px;
    max-height: 180px;
    width: min(34vh, 180px);
    height: min(34vh, 180px);
  }

  .song-title {
    margin-top: 8px;
    font-size: 17px;
  }

  .song-sub {
    margin-top: 2px;
    font-size: 11px;
  }

  .lyrics-wrap {
    flex-basis: 64px;
    min-height: 64px;
    margin-top: 6px;
  }

  .lyric-line {
    padding: 4px 0;
    font-size: 13px;
  }

  .lyric-line.active {
    font-size: 15px;
  }

  .lyric-empty {
    margin-top: 12px;
  }

  .progress-wrap {
    margin-top: 6px;
  }

  .time-row {
    margin-top: 4px;
  }

  .controls {
    gap: 22px;
    margin-top: 6px;
  }

  .ctrl {
    width: 40px;
    height: 40px;
  }

  .ctrl svg {
    width: 22px;
    height: 22px;
  }

  .play-btn {
    width: 54px;
    height: 54px;
  }

  .play-btn svg {
    width: 28px;
    height: 28px;
  }

  .bottom-row {
    margin-top: 4px;
  }

  .bottom-row button {
    width: 34px;
    height: 34px;
  }

  .bottom-row svg {
    width: 18px;
    height: 18px;
  }

  .bottom-row button.mode-btn {
    min-width: 70px;
    padding: 0 8px;
  }
}

@media (max-height: 560px) {
  .player {
    padding: calc(6px + var(--safe-top)) 16px calc(12px + var(--safe-bottom));
  }

  .drag-handle {
    width: 28px;
    height: 3px;
    margin: 1px auto 0;
  }

  .art-wrap {
    margin-top: 3px;
  }

  .art {
    width: 31vh;
    height: 31vh;
    max-width: 150px;
    max-height: 150px;
    width: min(31vh, 150px);
    height: min(31vh, 150px);
  }

  .song-title {
    margin-top: 5px;
    font-size: 16px;
  }

  .song-sub {
    margin-top: 1px;
    font-size: 10px;
  }

  .lyrics-wrap {
    flex-basis: 48px;
    min-height: 48px;
    margin-top: 4px;
  }

  .lyric-line {
    padding: 3px 0;
    font-size: 12px;
  }

  .lyric-line.active {
    font-size: 14px;
  }

  .progress-wrap {
    margin-top: 4px;
  }

  .time-row {
    margin-top: 2px;
    font-size: 10px;
  }

  .controls {
    gap: 18px;
    margin-top: 4px;
  }

  .ctrl {
    width: 36px;
    height: 36px;
  }

  .play-btn {
    width: 48px;
    height: 48px;
  }

  .play-btn svg {
    width: 25px;
    height: 25px;
  }

  .bottom-row {
    margin-top: 2px;
  }

  .bottom-row button {
    width: 32px;
    height: 32px;
  }

  .bottom-row svg {
    width: 17px;
    height: 17px;
  }

  .bottom-row button.mode-btn {
    min-width: 64px;
    padding: 0 7px;
  }

  .mode-btn span {
    font-size: 10px;
  }
}

@media (max-height: 520px) {
  .player.lyric-full .lyric-line {
    padding: 5px 4px;
    font-size: 16px;
  }

  .player.lyric-full .lyric-line.active,
  .player.lyric-full .lyric-line.preview {
    font-size: 18px;
  }
}

@media (max-width: 380px) {
  .bottom-row button {
    width: 32px;
    height: 32px;
  }

  .bottom-row button.mode-btn {
    min-width: 66px;
    padding: 0 6px;
  }

  .mode-btn span {
    margin-left: 3px;
    font-size: 10px;
  }
}
</style>
