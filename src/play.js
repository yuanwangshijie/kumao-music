import { reactive } from 'vue'
import { api, auth, ensureDevice, settings } from './api'
import { cacheSong, getOffline } from './offline'
import { showToast } from './toast'
import { fixImg } from './utils'
import { CONFIG, mediaProxyUrl } from './config'
import {
  appendShuffleBatch,
  buildShuffleOrder,
  nextCycleOrder,
  orderQueueSongs,
  queueWindow,
  trimPlayedOrder,
} from './services/playOrder.js'
import { playMedia } from './services/mediaPlayback.js'
import {
  mergeUniqueSongs,
  nextSequentialIndex,
  resolveResumeTime,
  shouldRefillQueue,
  shouldResumeTransientPause,
} from './services/playbackSession.js'
import { evaluatePlaybackHealth } from './services/playbackWatchdog.js'

const audio = new Audio()
audio.preload = 'auto'

function playAudio(onError) {
  playMedia(audio, onError)
}

export const player = reactive({
  queue: [],
  index: -1,
  playing: false,
  loading: false,
  currentTime: 0,
  duration: 0,
  lyric: [],
  lyricIndex: -1,
  mode: 'list',
  queueRefill: null,
  rate: Number(localStorage.getItem('kg_rate')) || 1,
  get current() {
    return this.queue[this.index] || null
  },
  get displayQueue() {
    const ordered =
      this.mode === 'shuffle' ? orderQueueSongs(this.queue, shuffleOrder) : this.queue
    return this.queueRefill
      ? queueWindow(ordered, this.current?.hash, RECOMMENDED_VISIBLE_COUNT)
      : ordered
  },
})

let seq = 0
let autoSkipCount = 0
let restoredResume = null
let wantPlaying = false
let transientPlaybackUntil = 0
let mediaSwitchPending = false
let retryPlaybackListener = null
let lastMediaAction = ''
let lastMediaActionAt = 0
let lastSave = 0
let refillSeq = 0
let refillPromise = null
let refillRetryAt = 0
let shuffleOrder = []
let shufflePos = -1
let shuffleHistory = []
const SHUFFLE_HISTORY_LIMIT = 50
const STALL_CHECK_INTERVAL = 2500
const STALL_THRESHOLD = 6000
const MAX_RECOVER_ATTEMPTS = 2
const TRANSIENT_PLAYBACK_GUARD = 3000
const QUEUE_REFILL_REMAINING = 4
const RECOMMENDED_VISIBLE_COUNT = 5
const RECOMMENDED_HISTORY_LIMIT = 50
const REFILL_RETRY_DELAYS = [0, 2000, 5000]
let watchdogTimer = null
let lastProgressAt = Date.now()
let lastProgressTime = -1
let recoverAttempts = 0
let recovering = false

const STATE_KEY = 'kg_player'
const TIME_KEY = 'kg_player_time'
const LYRIC_KEY = 'kg_lyric'

function isTransientPause() {
  return shouldResumeTransientPause({
    wantPlaying,
    guardUntil: transientPlaybackUntil,
    now: Date.now(),
  })
}

function clearPlaybackRetry() {
  if (!retryPlaybackListener) return
  audio.removeEventListener('canplay', retryPlaybackListener)
  retryPlaybackListener = null
}

function armPlaybackRetry(token) {
  clearPlaybackRetry()
  const retry = () => {
    if (token !== seq) return
    clearPlaybackRetry()
    if (wantPlaying && audio.paused) playAudio()
  }
  retryPlaybackListener = retry
  audio.addEventListener('canplay', retry)
}

function getCachedLyric(hash) {
  try {
    const saved = JSON.parse(localStorage.getItem(LYRIC_KEY) || 'null')
    return saved?.hash === hash && Array.isArray(saved.lines) ? saved.lines : []
  } catch {
    return []
  }
}

function saveCachedLyric(hash, lines) {
  try {
    localStorage.setItem(LYRIC_KEY, JSON.stringify({ hash, lines }))
  } catch {
    // 歌词缓存失败不影响播放
  }
}

function saveState() {
  const song = player.current
  if (!song?.hash) return
  try {
    localStorage.setItem(
      STATE_KEY,
      JSON.stringify({
        song,
        queue: player.queue,
        index: player.index,
        mode: player.mode,
        queueRefill: player.queueRefill,
        shuffleOrder,
        shufflePos,
        shuffleHistory,
      })
    )
  } catch {
    // 存储失败不影响播放
  }
}

function saveProgress() {
  const song = player.current
  if (!song?.hash) return
  try {
    localStorage.setItem(
      TIME_KEY,
      JSON.stringify({ hash: song.hash, time: audio.currentTime || player.currentTime || 0 })
    )
  } catch {
    // 存储失败不影响播放
  }
}

function restoreState() {
  try {
    const saved = JSON.parse(localStorage.getItem(STATE_KEY) || 'null')
    if (!saved?.song?.hash || !Array.isArray(saved.queue) || !saved.queue.length) return
    player.queue = saved.queue
    const rawIndex = Number.isInteger(saved.index) ? saved.index : 0
    player.index = Math.min(Math.max(rawIndex, 0), saved.queue.length - 1)
    player.mode = MODES.includes(saved.mode) ? saved.mode : 'list'
    player.queueRefill = normalizeQueueRefill(saved.queueRefill)
    restoreShuffleState(saved)
    trimRecommendationQueue()
    const song = player.current || saved.song
    let savedTime = Number(saved.time) || 0
    try {
      const progress = JSON.parse(localStorage.getItem(TIME_KEY) || 'null')
      if (progress?.hash === song.hash) savedTime = Number(progress.time) || 0
    } catch {
      // 进度损坏时忽略
    }
    player.currentTime = savedTime
    player.duration = (song.duration || 0) / 1000
    restoredResume = savedTime > 0 ? { hash: song.hash, time: savedTime } : null
    player.lyric = getCachedLyric(song.hash)
    if (!player.lyric.length) loadLyric(song, seq)
  } catch {
    // 恢复失败时从空状态开始
  }
}

function syncLyric() {
  const lines = player.lyric
  let index = -1
  const current = audio.currentTime + CONFIG.lyricOffset
  let lo = 0
  let hi = lines.length - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid].time <= current) {
      index = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  player.lyricIndex = index
}

function resetRecovery() {
  recoverAttempts = 0
  recovering = false
}

function markProgress() {
  lastProgressAt = Date.now()
  lastProgressTime = audio.currentTime || 0
}

function stopWatchdog() {
  if (watchdogTimer) {
    clearInterval(watchdogTimer)
    watchdogTimer = null
  }
}

function startWatchdog() {
  markProgress()
  if (watchdogTimer) return
  watchdogTimer = setInterval(checkPlaybackHealth, STALL_CHECK_INTERVAL)
}

function checkPlaybackHealth() {
  if (!player.current) {
    stopWatchdog()
    return
  }
  if (player.loading) {
    lastProgressAt = Date.now()
    return
  }
  const now = Date.now()
  const currentTime = audio.currentTime || 0
  if (currentTime !== lastProgressTime) {
    lastProgressTime = currentTime
    lastProgressAt = now
  }
  const state = evaluatePlaybackHealth({
    playing: player.playing,
    loading: player.loading,
    paused: audio.paused,
    ended: audio.ended,
    offline: typeof navigator !== 'undefined' && navigator.onLine === false,
    currentTime,
    lastProgressAt,
    now,
    threshold: STALL_THRESHOLD,
  })
  if (state === 'ok' || state === 'wait') return
  if (state === 'resume') {
    lastProgressAt = now
    playAudio()
    return
  }
  handlePlaybackStall()
}

function recoverPlayback() {
  if (recovering || !player.current) return
  recovering = true
  const target = Number.isFinite(audio.currentTime) ? audio.currentTime : player.currentTime || 0
  const song = player.current
  const request = load(player.index, true, { hash: song.hash, time: target })
  const done = () => {
    recovering = false
  }
  request.then(done, done)
}

function handlePlaybackStall() {
  if (recovering) return
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    lastProgressAt = Date.now()
    return
  }
  if (recoverAttempts >= MAX_RECOVER_ATTEMPTS) {
    stopWatchdog()
    wantPlaying = false
    transientPlaybackUntil = 0
    mediaSwitchPending = false
    player.playing = false
    audio.pause()
    showToast('播放卡住，请点击播放重试')
    return
  }
  recoverAttempts += 1
  showToast('播放卡住，正在重新连接…')
  recoverPlayback()
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || !player.playing) return
    setTimeout(() => {
      if (player.playing && audio.paused && !player.loading) {
        playAudio(() => recoverPlayback())
      }
      checkPlaybackHealth()
    }, 800)
  })
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    if (!player.playing) return
    lastProgressAt = Date.now() - STALL_THRESHOLD + 1500
    setTimeout(checkPlaybackHealth, 1500)
  })
}

audio.addEventListener('play', () => {
  player.playing = true
  startWatchdog()
  audio.playbackRate = player.rate
  if (!player.lyric.length && player.current) loadLyric(player.current, seq)
  if (isMediaSessionSupported()) navigator.mediaSession.playbackState = 'playing'
})
audio.addEventListener('playing', () => {
  wantPlaying = true
  recoverAttempts = 0
  player.playing = true
  markProgress()
  startWatchdog()
  if (isMediaSessionSupported()) navigator.mediaSession.playbackState = 'playing'
})
audio.addEventListener('seeked', () => {
  markProgress()
  updatePositionState()
})
audio.addEventListener('error', () => {
  if (!player.current || !player.playing || player.loading) return
  handlePlaybackStall()
})
audio.addEventListener('pause', () => {
  if (!audio.paused) return
  if (isTransientPause()) {
    if (isMediaSessionSupported()) {
      try {
        navigator.mediaSession.playbackState = 'playing'
      } catch {
        // 旧浏览器可能拒绝写入媒体状态
      }
    }
    setTimeout(() => {
      if (wantPlaying && audio.paused && isTransientPause()) playAudio()
    }, 80)
    return
  }
  wantPlaying = false
  transientPlaybackUntil = 0
  mediaSwitchPending = false
  player.playing = false
  stopWatchdog()
  if (isMediaSessionSupported()) navigator.mediaSession.playbackState = 'paused'
})
audio.addEventListener('timeupdate', () => {
  markProgress()
  player.currentTime = audio.currentTime || 0
  syncLyric()
  if (Date.now() - lastSave > 2000) {
    lastSave = Date.now()
    saveProgress()
  }
  if (Date.now() - lastPositionUpdate > 1000) {
    lastPositionUpdate = Date.now()
    updatePositionState()
  }
})
audio.addEventListener('loadedmetadata', () => {
  player.duration = audio.duration || 0
  updatePositionState()
})
audio.addEventListener('ended', () => {
  stopWatchdog()
  if (player.mode === 'single') {
    audio.currentTime = 0
    playAudio()
  } else {
    next()
  }
})

// 锁屏 / 控制中心媒体控制（iOS 只有注册了 previoustrack / nexttrack 才会显示切歌按钮）
function isMediaSessionSupported() {
  return typeof navigator !== 'undefined' && 'mediaSession' in navigator
}

function bindAction(action, handler) {
  try {
    navigator.mediaSession.setActionHandler(action, handler)
  } catch {
    // 浏览器不支持该动作时忽略
  }
}

function runMediaTrackAction(action, handler) {
  const now = Date.now()
  if (lastMediaAction === action && now - lastMediaActionAt < 200) return
  lastMediaAction = action
  lastMediaActionAt = now
  wantPlaying = true
  mediaSwitchPending = true
  transientPlaybackUntil = now + TRANSIENT_PLAYBACK_GUARD
  if (isMediaSessionSupported()) {
    try {
      navigator.mediaSession.playbackState = 'playing'
    } catch {
      // 部分旧浏览器不允许直接写入播放状态
    }
  }
  handler()
}

function mediaArtworkUrl(url, size) {
  if (!url) return ''
  const proxied = fixImg(url, size)
  try {
    return new URL(proxied, window.location.href).toString()
  } catch {
    return proxied
  }
}

const DEFAULT_TITLE = '酷猫音乐'

function updateMediaSession(song) {
  // iOS 锁屏媒体卡片有时会回退到网页标题，这里同步成当前歌曲，避免显示应用名
  document.title = song?.name
    ? song.singer
      ? `${song.name} - ${song.singer}`
      : song.name
    : DEFAULT_TITLE
  if (!isMediaSessionSupported() || typeof MediaMetadata === 'undefined') return
  const artwork = []
  if (song?.cover) {
    artwork.push({ src: mediaArtworkUrl(song.cover, 240), sizes: '240x240', type: 'image/jpeg' })
    const big = song.cover.replace('/240/', '/512/')
    if (big !== song.cover) {
      artwork.push({ src: mediaArtworkUrl(big, 512), sizes: '512x512', type: 'image/jpeg' })
    }
  }
  navigator.mediaSession.metadata = new MediaMetadata({
    title: song?.name || '',
    artist: song?.singer || '',
    album: song?.album || '',
    artwork,
  })
}

function updatePositionState() {
  if (!isMediaSessionSupported() || typeof navigator.mediaSession.setPositionState !== 'function') return
  const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0
  if (!duration) return
  try {
    navigator.mediaSession.setPositionState({
      duration,
      position: Math.min(Math.max(audio.currentTime || 0, 0), duration),
      playbackRate: player.rate || 1,
    })
  } catch {
    // 位置状态更新失败不影响播放
  }
}

let lastPositionUpdate = 0

if (isMediaSessionSupported()) {
  bindAction('play', () => {
    wantPlaying = true
    transientPlaybackUntil = 0
    mediaSwitchPending = false
    if (audio.paused) playAudio()
  })
  bindAction('pause', () => {
    if (isTransientPause()) return
    wantPlaying = false
    transientPlaybackUntil = 0
    mediaSwitchPending = false
    audio.pause()
  })
  bindAction('previoustrack', () => runMediaTrackAction('previous', prev))
  bindAction('nexttrack', () => runMediaTrackAction('next', next))
  bindAction('stop', () => {
    wantPlaying = false
    transientPlaybackUntil = 0
    mediaSwitchPending = false
    audio.pause()
    audio.currentTime = 0
    document.title = DEFAULT_TITLE
  })
  bindAction('seekto', (details) => {
    if (details && typeof details.seekTime === 'number') seek(details.seekTime)
  })
  bindAction('seekbackward', (details) => {
    seek(Math.max(0, (audio.currentTime || 0) - (details?.seekOffset || 10)))
  })
  bindAction('seekforward', (details) => {
    const max =
      Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : player.duration || 0
    const target = (audio.currentTime || 0) + (details?.seekOffset || 10)
    seek(max ? Math.min(max, target) : target)
  })
}

if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (event) => {
    const key = event.key || ''
    const code = event.keyCode || event.which
    if (key === 'MediaTrackNext' || key === 'MediaNextTrack' || code === 176) {
      event.preventDefault()
      runMediaTrackAction('next', next)
    } else if (key === 'MediaTrackPrevious' || key === 'MediaPrevTrack' || code === 177) {
      event.preventDefault()
      runMediaTrackAction('previous', prev)
    } else if (key === 'MediaPlayPause' || code === 179) {
      event.preventDefault()
      toggle()
    }
  })
}

function addHistory(song) {
  if (!song?.hash) return
  const list = getHistory().filter((s) => s.hash !== song.hash)
  list.unshift(song)
  localStorage.setItem('kg_history', JSON.stringify(list.slice(0, CONFIG.historyLimit)))
}

async function loadLyric(song, token, attempt = 0) {
  try {
    const lines = await api.lyric(song)
    if (token !== seq || player.current?.hash !== song.hash) return
    if (lines.length) {
      player.lyric = lines
      saveCachedLyric(song.hash, lines)
      syncLyric()
    } else if (attempt === 0) {
      setTimeout(() => {
        if (token === seq && player.current?.hash === song.hash && !player.lyric.length) {
          loadLyric(song, token, 1)
        }
      }, 1200)
    }
  } catch {
    if (attempt === 0 && token === seq && player.current?.hash === song.hash) {
      setTimeout(() => {
        if (token === seq && player.current?.hash === song.hash && !player.lyric.length) {
          loadLyric(song, token, 1)
        }
      }, 1200)
    }
  }
}

async function load(index, autoplay = true, resume = null) {
  if (index < 0 || index >= player.queue.length) return
  const token = ++seq
  const song = player.queue[index]
  const savedResume = restoredResume
  restoredResume = null
  if (!auth.token) {
    const cached = await getOffline(song?.hash).catch(() => null)
    if (token !== seq) return
    if (!cached) {
      showToast('请先登录后再播放该歌曲')
      return
    }
  }
  player.loading = true

  try {
    let url = ''
    let offlineLyric = null
    const offline = await getOffline(song.hash)
    if (offline) {
      url = offline.url
      offlineLyric = offline.lyric
    } else {
      await ensureDevice()
      url = await api.songUrl(song)
    }
    if (token !== seq) return
    if (!url) throw new Error('该歌曲暂无播放地址')
    const currentIndex = player.queue.indexOf(song)
    if (currentIndex < 0) return
    player.index = currentIndex
    // 真正切歌时才清空歌词和进度，避免加载中/失败时把当前歌词清空
    const cachedLyric = offlineLyric?.length ? offlineLyric : getCachedLyric(song.hash)
    player.lyric = cachedLyric
    player.lyricIndex = -1
    player.currentTime = 0
    player.duration = (song.duration || 0) / 1000
    if (player.lyric.length) syncLyric()
    // HTTPS 页面不能直接播放 http 音频，统一走同源 /media 代理
    const playUrl = !offline && url.startsWith('http://') ? mediaProxyUrl(url) : url
    if (autoplay) {
      wantPlaying = true
      if (mediaSwitchPending) {
        mediaSwitchPending = false
        transientPlaybackUntil = Date.now() + TRANSIENT_PLAYBACK_GUARD
      }
    } else {
      wantPlaying = false
      transientPlaybackUntil = 0
      clearPlaybackRetry()
    }
    audio.src = playUrl
    audio.playbackRate = player.rate
    lastProgressAt = Date.now()
    lastProgressTime = 0
    autoSkipCount = 0
    updateMediaSession(song)
    if (!offline && url && settings.autoCache && !navigator.connection?.saveData) {
      cacheSong(song, { url, silent: true }).catch(() => {})
    }
    const target = resolveResumeTime(song.hash, resume, savedResume)
    if (target > 0) {
      const restorePosition = () => {
        audio.removeEventListener('loadedmetadata', restorePosition)
        audio.currentTime = target
      }
      audio.addEventListener('loadedmetadata', restorePosition)
    }
    if (autoplay) {
      armPlaybackRetry(token)
      playAudio((error) => {
        if (error?.name === 'NotAllowedError' && !isTransientPause()) {
          showToast('点击播放按钮开始播放')
        }
      })
    }
    addHistory(song)
    if (!player.lyric.length) loadLyric(song, token)
    saveState()
    saveProgress()
    maybeRefillQueue()
  } catch (error) {
    if (token === seq) {
      const offline =
        error.offline || (typeof navigator !== 'undefined' && navigator.onLine === false)
      if (offline) {
        mediaSwitchPending = false
        showToast('离线模式无法播放该歌曲，请联网后缓存')
      } else if (
        auth.token &&
        (player.queue.length > 1 || player.queueRefill) &&
        autoSkipCount < Math.min(Math.max(player.queue.length, 2), CONFIG.maxAutoSkip)
      ) {
        autoSkipCount += 1
        showToast(`${error.message || '播放失败'}，已自动切到下一首`)
        advanceToNext(index, song.hash)
      } else {
        mediaSwitchPending = false
        autoSkipCount = 0
        showToast(error.message || '播放失败')
      }
    }
  } finally {
    if (token === seq) player.loading = false
  }
}

function normalizeQueueRefill(value) {
  if (!value || typeof value !== 'object') return null
  const rawTagid = value.tagid
  const tagid = rawTagid === null || rawTagid === undefined ? null : Number(rawTagid)
  if (tagid !== null && !Number.isFinite(tagid)) return null
  return {
    aiPage: Math.max(1, Math.trunc(Number(value.aiPage) || 1)),
    tagid,
    radioMode: value.radioMode === 'small' ? 'small' : 'normal',
    radioCurMark: value.radioCurMark ? String(value.radioCurMark) : '',
  }
}

function refillRequest(meta) {
  if (meta.tagid === null) {
    const page = meta.aiPage + 1
    return api.aiFreeRecommend(page, 5).then((result) => ({ ...result, page }))
  }
  if (meta.tagid > 0) return api.aiFreeSceneSongs(meta.tagid, 5)
  let song = player.current
  let playtime = audio.currentTime || player.currentTime || 0
  const previousHash = player.mode === 'shuffle' ? shuffleHistory[shuffleHistory.length - 1] : ''
  const previous =
    player.mode === 'shuffle'
      ? player.queue.find((item) => item.hash === previousHash)
      : player.index > 0
        ? player.queue[player.index - 1]
        : null
  if (previous) {
    song = previous
    playtime = (previous.duration || 0) / 1000
  }
  return api.aiFreeRadioSongs(meta.radioMode === 'small' ? 'small' : 'normal', {
    action: 'play',
    hash: song?.hash || '',
    songid: song?.trackId || song?.audioId || 0,
    playtime,
    remainSongCount: remainingQueueCount(),
    curMark: meta.radioCurMark,
  })
}

function remainingQueueCount() {
  if (!player.queue.length) return 0
  if (player.mode === 'shuffle') {
    syncShuffleOrder()
    const position = shuffleOrder.indexOf(player.current?.hash)
    if (position >= 0) return Math.max(0, shuffleOrder.length - position - 1)
  }
  return Math.max(0, player.queue.length - player.index - 1)
}

function trimRecommendationQueue() {
  const currentHash = player.current?.hash
  if (!currentHash || !player.queueRefill) return
  if (player.mode === 'shuffle') {
    syncShuffleOrder()
    const trimmed = trimPlayedOrder(shuffleOrder, currentHash, RECOMMENDED_HISTORY_LIMIT)
    if (!trimmed.removed.length) return
    const removed = new Set(trimmed.removed)
    shuffleOrder = trimmed.order
    shufflePos = shuffleOrder.indexOf(currentHash)
    shuffleHistory = shuffleHistory.filter((hash) => !removed.has(hash))
    player.queue = player.queue.filter((song) => !removed.has(song.hash))
    const index = indexOfHash(currentHash)
    if (index >= 0) player.index = index
    return
  }
  const removeCount = Math.max(0, player.index - RECOMMENDED_HISTORY_LIMIT)
  if (!removeCount) return
  player.queue.splice(0, removeCount)
  player.index -= removeCount
}

function appendRecommendedSongs(incoming) {
  const queue = mergeUniqueSongs(player.queue, incoming)
  const added = queue.length - player.queue.length
  if (!added) return 0
  const fresh = queue.slice(player.queue.length)
  const currentHash = player.current?.hash
  if (player.mode === 'shuffle') {
    syncShuffleOrder()
    shuffleOrder = appendShuffleBatch(
      shuffleOrder,
      fresh.map((song) => song.hash)
    )
    shufflePos = shuffleOrder.indexOf(currentHash)
  }
  player.queue = [...player.queue, ...fresh]
  if (player.mode === 'shuffle') syncShuffleOrder()
  trimRecommendationQueue()
  saveState()
  return added
}

function wait(ms) {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve()
}

async function performRefill(token, meta) {
  for (const delay of REFILL_RETRY_DELAYS) {
    await wait(delay)
    if (token !== refillSeq || player.queueRefill !== meta) {
      return { ok: false, added: 0, cancelled: true }
    }
    try {
      const result = await refillRequest(meta)
      if (token !== refillSeq || player.queueRefill !== meta) {
        return { ok: false, added: 0, cancelled: true }
      }
      if (result.page) meta.aiPage = result.page
      if (result.curMark) meta.radioCurMark = result.curMark
      const added = appendRecommendedSongs(Array.isArray(result.songs) ? result.songs : [])
      if (added) return { ok: true, added }
    } catch {
      // 失败后按重试间隔继续
    }
  }
  return { ok: false, added: 0 }
}

function refillQueue() {
  const meta = player.queueRefill
  if (!meta || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return Promise.resolve({ ok: false, added: 0 })
  }
  if (refillPromise) return refillPromise
  const token = refillSeq
  const task = performRefill(token, meta)
  refillPromise = task.then(
    (result) => {
      if (token === refillSeq) {
        refillPromise = null
        refillRetryAt = result.ok ? 0 : Date.now() + 15000
      }
      return result
    },
    () => {
      if (token === refillSeq) {
        refillPromise = null
        refillRetryAt = Date.now() + 15000
      }
      return { ok: false, added: 0 }
    }
  )
  return refillPromise
}

function maybeRefillQueue() {
  if (!player.queueRefill || refillPromise || Date.now() < refillRetryAt) return
  if (player.mode === 'shuffle') syncShuffleOrder()
  if (
    shouldRefillQueue({
      queueLength: player.queue.length,
      index: player.index,
      mode: player.mode,
      shuffleOrder,
      currentHash: player.current?.hash,
      threshold: QUEUE_REFILL_REMAINING,
    })
  ) {
    refillQueue()
  }
}

export async function playList(songs, index = 0, options = {}) {
  if (!songs?.length) return
  resetRecovery()
  const list = songs.map((s) => ({ ...s }))
  const target = Math.min(Math.max(index, 0), list.length - 1)
  if (!auth.token) {
    const cached = await getOffline(list[target]?.hash).catch(() => null)
    if (!cached) {
      showToast('请先登录后再播放该歌曲')
      return
    }
  }
  player.queue = list
  refillSeq += 1
  refillPromise = null
  refillRetryAt = 0
  player.queueRefill = normalizeQueueRefill(options.queueRefill)
  if (player.mode === 'shuffle') {
    startShuffle(list[target]?.hash)
  } else {
    shuffleOrder = []
    shufflePos = -1
    shuffleHistory = []
  }
  load(target)
}

export function playSong(song) {
  playList([song], 0)
}

export function toggle() {
  if (!player.current) return
  resetRecovery()
  if (!audio.src) {
    load(player.index, true)
    return
  }
  if (audio.paused) {
    wantPlaying = true
    transientPlaybackUntil = 0
    playAudio()
  } else {
    wantPlaying = false
    transientPlaybackUntil = 0
    mediaSwitchPending = false
    audio.pause()
  }
}

function randomIndex() {
  if (player.queue.length <= 1) return player.index
  let index = player.index
  while (index === player.index) index = Math.floor(Math.random() * player.queue.length)
  return index
}

function queueHashes() {
  return player.queue.map((song) => song.hash)
}

function indexOfHash(hash) {
  return player.queue.findIndex((song) => song.hash === hash)
}

function pushShuffleHistory(hash) {
  if (!hash || shuffleHistory[shuffleHistory.length - 1] === hash) return
  shuffleHistory.push(hash)
  if (shuffleHistory.length > SHUFFLE_HISTORY_LIMIT) shuffleHistory.shift()
}

function syncShuffleOrder() {
  const hashes = queueHashes()
  const queueSet = new Set(hashes)
  shuffleOrder = shuffleOrder.filter((hash) => queueSet.has(hash))
  for (const hash of hashes) {
    if (!shuffleOrder.includes(hash)) shuffleOrder.push(hash)
  }
  shuffleHistory = shuffleHistory.filter((hash) => queueSet.has(hash))
  const currentHash = player.current?.hash
  if (currentHash) {
    if (!shuffleOrder.includes(currentHash)) shuffleOrder.unshift(currentHash)
    shufflePos = shuffleOrder.indexOf(currentHash)
  } else {
    shufflePos = -1
  }
}

function startShuffle(currentHash) {
  shuffleOrder = buildShuffleOrder(queueHashes(), currentHash)
  shufflePos = currentHash ? Math.max(shuffleOrder.indexOf(currentHash), 0) : -1
  shuffleHistory = []
}

function restoreShuffleState(saved) {
  const hashes = queueHashes()
  const queueSet = new Set(hashes)
  shuffleOrder = Array.isArray(saved?.shuffleOrder)
    ? saved.shuffleOrder.filter((hash) => typeof hash === 'string' && queueSet.has(hash))
    : []
  shuffleHistory = Array.isArray(saved?.shuffleHistory)
    ? saved.shuffleHistory
        .filter((hash) => typeof hash === 'string' && queueSet.has(hash))
        .slice(-SHUFFLE_HISTORY_LIMIT)
    : []
  shufflePos = Number.isInteger(saved?.shufflePos) ? saved.shufflePos : -1
  if (player.mode !== 'shuffle') {
    shuffleOrder = []
    shufflePos = -1
    shuffleHistory = []
    return
  }
  const currentHash = player.current?.hash
  if (!shuffleOrder.length || (currentHash && !shuffleOrder.includes(currentHash))) {
    startShuffle(currentHash)
    return
  }
  const pos = currentHash ? shuffleOrder.indexOf(currentHash) : -1
  if (pos >= 0) shufflePos = pos
  else if (shufflePos < 0 || shufflePos >= shuffleOrder.length) shufflePos = 0
}

function nextShuffle(fromHash = player.current?.hash) {
  syncShuffleOrder()
  const currentHash = fromHash || player.current?.hash
  if (!shuffleOrder.length) startShuffle(currentHash)
  const currentPos = shuffleOrder.indexOf(currentHash)
  if (currentPos >= 0 && currentPos < shuffleOrder.length - 1) {
    const nextHash = shuffleOrder[currentPos + 1]
    const index = indexOfHash(nextHash)
    if (index >= 0) {
      pushShuffleHistory(currentHash)
      shufflePos = currentPos + 1
      load(index)
      return
    }
  }
  pushShuffleHistory(currentHash)
  shuffleOrder = nextCycleOrder(queueHashes(), currentHash)
  shufflePos = 0
  const index = indexOfHash(shuffleOrder[0])
  if (index >= 0) load(index)
}

function prevShuffle() {
  syncShuffleOrder()
  while (shuffleHistory.length) {
    const hash = shuffleHistory.pop()
    const index = indexOfHash(hash)
    if (index < 0) continue
    const pos = shuffleOrder.indexOf(hash)
    if (pos >= 0) shufflePos = pos
    load(index)
    return
  }
  if (shufflePos > 0) {
    shufflePos -= 1
    const index = indexOfHash(shuffleOrder[shufflePos])
    if (index >= 0) {
      load(index)
      return
    }
  }
  const index = randomIndex()
  const pos = shuffleOrder.indexOf(player.queue[index]?.hash)
  shufflePos = pos >= 0 ? pos : shufflePos
  load(index)
}

function isRecommendationEnd(index, fromHash) {
  if (!player.queueRefill) return false
  if (player.mode === 'shuffle') {
    syncShuffleOrder()
    const position = shuffleOrder.indexOf(fromHash)
    return position < 0 || position >= shuffleOrder.length - 1
  }
  return index >= player.queue.length - 1
}

async function advanceRecommendationQueue(fromHash) {
  const meta = player.queueRefill
  const playbackToken = seq
  const refillToken = refillSeq
  player.loading = true
  const result = await refillQueue()
  if (playbackToken !== seq || refillToken !== refillSeq || player.queueRefill !== meta) return false
  if (!result.ok || !result.added) {
    player.loading = false
    showToast('AI 推荐获取失败，请稍后重试')
    return false
  }
  if (player.mode === 'shuffle') {
    syncShuffleOrder()
    const position = shuffleOrder.indexOf(fromHash)
    if (position >= 0 && position < shuffleOrder.length - 1) {
      const nextIndex = indexOfHash(shuffleOrder[position + 1])
      if (nextIndex >= 0) {
        pushShuffleHistory(fromHash)
        shufflePos = position + 1
        load(nextIndex)
        return true
      }
    }
  } else {
    const currentIndex = indexOfHash(fromHash)
    if (currentIndex >= 0 && currentIndex + 1 < player.queue.length) {
      load(currentIndex + 1)
      return true
    }
  }
  player.loading = false
  showToast('AI 推荐已补充，但未能找到下一首')
  return false
}

function advanceToNext(index, fromHash) {
  if (isRecommendationEnd(index, fromHash)) {
    advanceRecommendationQueue(fromHash)
    return
  }
  if (player.mode === 'shuffle') nextShuffle(fromHash)
  else load(nextSequentialIndex(index, player.queue.length))
}

export function next() {
  if (!player.queue.length) return
  resetRecovery()
  advanceToNext(player.index, player.current?.hash)
}

export function prev() {
  if (!player.queue.length) return
  resetRecovery()
  if (player.mode === 'shuffle') prevShuffle()
  else load((player.index - 1 + player.queue.length) % player.queue.length)
}

export function playAt(index) {
  if (index < 0 || index >= player.queue.length) return
  resetRecovery()
  if (player.mode === 'shuffle') {
    syncShuffleOrder()
    const currentHash = player.current?.hash
    const hash = player.queue[index]?.hash
    const pos = shuffleOrder.indexOf(hash)
    if (pos >= 0) shufflePos = pos
    else startShuffle(hash)
    if (currentHash !== hash) pushShuffleHistory(currentHash)
  }
  load(index)
}

function stopPlayback() {
  seq += 1
  refillSeq += 1
  refillPromise = null
  refillRetryAt = 0
  wantPlaying = false
  transientPlaybackUntil = 0
  mediaSwitchPending = false
  clearPlaybackRetry()
  stopWatchdog()
  resetRecovery()
  shuffleOrder = []
  shufflePos = -1
  shuffleHistory = []
  player.index = -1
  player.playing = false
  player.currentTime = 0
  player.duration = 0
  player.lyric = []
  player.lyricIndex = -1
  player.queueRefill = null
  audio.pause()
  audio.removeAttribute('src')
  audio.load()
  try {
    localStorage.removeItem(STATE_KEY)
    localStorage.removeItem(TIME_KEY)
  } catch {
    // 忽略存储异常
  }
}

export function clearQueue() {
  player.queue = []
  stopPlayback()
}

export function moveInQueue(from, to) {
  if (from === to || from < 0 || to < 0 || from >= player.queue.length || to >= player.queue.length)
    return
  const current = player.current
  const [item] = player.queue.splice(from, 1)
  player.queue.splice(to, 0, item)
  if (current) {
    const index = player.queue.indexOf(current)
    if (index >= 0) player.index = index
  }
  syncShuffleOrder()
  saveState()
  maybeRefillQueue()
}

export function removeFromQueue(index) {
  if (index < 0 || index >= player.queue.length) return
  const wasCurrent = index === player.index
  const wasPlaying = player.playing
  player.queue.splice(index, 1)
  if (!player.queue.length) {
    stopPlayback()
    return
  }
  if (index < player.index) player.index -= 1
  else if (wasCurrent) {
    if (player.index >= player.queue.length) player.index = player.queue.length - 1
    syncShuffleOrder()
    load(player.index, wasPlaying)
  } else {
    syncShuffleOrder()
  }
  saveState()
  maybeRefillQueue()
}

const RATES = [1, 1.25, 1.5, 2, 0.75]

export function cycleRate() {
  player.rate = RATES[(RATES.indexOf(player.rate) + 1) % RATES.length] || 1
  audio.playbackRate = player.rate
  localStorage.setItem('kg_rate', String(player.rate))
  showToast(`播放速度 ${player.rate}x`)
}

const SLEEP_KEY = 'kg_sleep_until'
export const sleep = reactive({
  until: Number(localStorage.getItem(SLEEP_KEY)) || 0,
  now: Date.now(),
})

function checkSleep() {
  sleep.now = Date.now()
  if (!sleep.until) return
  if (sleep.now >= sleep.until) {
    sleep.until = 0
    wantPlaying = false
    transientPlaybackUntil = 0
    mediaSwitchPending = false
    localStorage.removeItem(SLEEP_KEY)
    audio.pause()
    showToast('睡眠定时器已停止播放')
  }
}

export function setSleep(minutes) {
  if (!minutes) {
    sleep.until = 0
    localStorage.removeItem(SLEEP_KEY)
    showToast('已关闭睡眠定时器')
    return
  }
  sleep.until = Date.now() + minutes * 60000
  localStorage.setItem(SLEEP_KEY, String(sleep.until))
  showToast(`将在 ${minutes} 分钟后停止播放`)
}

setInterval(checkSleep, 1000)
checkSleep()

export function seek(seconds) {
  resetRecovery()
  lastProgressAt = Date.now()
  if (!Number.isFinite(seconds)) return
  const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : player.duration || 0
  const target = duration ? Math.min(Math.max(seconds, 0), duration) : Math.max(seconds, 0)
  audio.currentTime = target
  player.currentTime = target
  saveProgress()
}

const MODES = ['list', 'single', 'shuffle']
const MODE_LABELS = { list: '列表循环', single: '单曲循环', shuffle: '随机播放' }

export function toggleMode() {
  player.mode = MODES[(MODES.indexOf(player.mode) + 1) % MODES.length]
  if (player.mode === 'shuffle') {
    startShuffle(player.current?.hash)
  } else {
    shuffleOrder = []
    shufflePos = -1
    shuffleHistory = []
  }
  showToast(MODE_LABELS[player.mode])
  saveState()
}

export function getHistory() {
  try {
    return JSON.parse(localStorage.getItem('kg_history') || '[]')
  } catch {
    return []
  }
}

export function clearHistory() {
  localStorage.removeItem('kg_history')
}

restoreState()
