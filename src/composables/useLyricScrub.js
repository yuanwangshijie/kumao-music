import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { player, seek } from '../play'
import { findLyricIndex, fmtDuration } from '../utils'
import { CONFIG } from '../config'

export function useLyricScrub(lyricBox) {
  let lyricScrollRaf = 0
  let pendingScrollIndex = -1
  let pendingScrollSmooth = true

  function scrollToLyricIndex(index, smooth = true) {
    if (index < 0 || !lyricBox.value) return
    const box = lyricBox.value
    const el = box.querySelector(`[data-index="${index}"]`)
    if (!el) return
    const top = el.offsetTop - box.clientHeight / 2 + el.offsetHeight / 2
    const targetTop = Math.max(0, top)
    try {
      if (typeof box.scrollTo === 'function' && 'scrollBehavior' in document.documentElement.style) {
        box.scrollTo({ top: targetTop, behavior: smooth ? 'smooth' : 'auto' })
      } else {
        box.scrollTop = targetTop
      }
    } catch {
      box.scrollTop = targetTop
    }
  }

  function scheduleScrollLyric(index, smooth = true) {
    pendingScrollIndex = index
    pendingScrollSmooth = smooth
    if (lyricScrollRaf) return
    lyricScrollRaf = requestAnimationFrame(() => {
      lyricScrollRaf = 0
      scrollToLyricIndex(pendingScrollIndex, pendingScrollSmooth)
    })
  }

  async function scrollActiveLyric() {
    if (!lyricBox.value) return
    await nextTick()
    if (scrubbing.value) return
    if (activeLyricIndex.value < 0) {
      lyricBox.value.scrollTop = 0
      return
    }
    scheduleScrollLyric(activeLyricIndex.value, true)
  }

  const fullLyric = ref(false)
  const scrubbing = ref(false)
  const scrubPending = ref(false)
  const scrubTime = ref(0)
  const scrubVisible = computed(() => scrubbing.value || scrubPending.value)
  let wakeLock = null
  let lyricHistoryPushed = false
  let lyricPointer = null
  let suppressClickAfterDrag = false
  let suppressClickTimer = null
  let scrubTimer = null
  const SCRUB_SECONDS_PER_PX = CONFIG.scrubSecondsPerPx
  const SCRUB_PREVIEW_TIMEOUT = CONFIG.scrubPreviewTimeout
  const SCRUB_THRESHOLD_PX = CONFIG.scrubThresholdPx

  function clearScrubTimer() {
    if (scrubTimer) {
      clearTimeout(scrubTimer)
      scrubTimer = null
    }
  }

  function scheduleScrubTimeout() {
    clearScrubTimer()
    scrubTimer = setTimeout(() => {
      scrubTimer = null
      if (!scrubPending.value) return
      cancelScrub()
      nextTick(scrollActiveLyric)
    }, SCRUB_PREVIEW_TIMEOUT)
  }

  const previewLyricIndex = computed(() =>
    scrubVisible.value ? findLyricIndex(player.lyric, scrubTime.value) : -1
  )
  const activeLyricIndex = computed(() =>
    scrubVisible.value ? previewLyricIndex.value : player.lyricIndex
  )
  const scrubLabel = computed(() => fmtDuration((scrubTime.value || 0) * 1000))

  watch(activeLyricIndex, (index) => {
    if (scrubbing.value && index >= 0) scheduleScrollLyric(index, false)
    else scrollActiveLyric()
  })

  function consumeClickAfterDrag() {
    if (!suppressClickAfterDrag) return false
    suppressClickAfterDrag = false
    if (suppressClickTimer) {
      clearTimeout(suppressClickTimer)
      suppressClickTimer = null
    }
    return true
  }

  function markDragEnded() {
    suppressClickAfterDrag = true
    if (suppressClickTimer) clearTimeout(suppressClickTimer)
    suppressClickTimer = setTimeout(() => {
      suppressClickAfterDrag = false
      suppressClickTimer = null
    }, 400)
  }

  function startLyricScrub(id, clientY) {
    if (lyricPointer || !player.duration) return false
    clearScrubTimer()
    lyricPointer = {
      id,
      startY: clientY,
      base: scrubPending.value ? scrubTime.value : player.currentTime || 0,
      moved: false,
    }
    return true
  }

  function onLyricPointerDown(event) {
    if (!fullLyric.value) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (!startLyricScrub(event.pointerId, event.clientY)) return
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId)
    } catch {
      // 某些环境不支持指针捕获
    }
  }

  function moveLyricScrub(id, clientY, event) {
    if (!lyricPointer || id !== lyricPointer.id) return
    const dy = clientY - lyricPointer.startY
    if (!lyricPointer.moved) {
      if (Math.abs(dy) < SCRUB_THRESHOLD_PX) return
      lyricPointer.moved = true
      lyricPointer.startY = clientY
      scrubbing.value = true
      scrubTime.value = Math.max(0, Math.min(player.duration || 0, lyricPointer.base))
    }
    if (event.cancelable) event.preventDefault()
    const duration = player.duration || 0
    scrubTime.value = Math.max(
      0,
      Math.min(duration, lyricPointer.base - (clientY - lyricPointer.startY) * SCRUB_SECONDS_PER_PX)
    )
  }

  function onLyricPointerMove(event) {
    moveLyricScrub(event.pointerId, event.clientY, event)
  }

  function finishLyricScrub(id, currentTarget) {
    if (!lyricPointer || (id !== undefined && id !== lyricPointer.id)) return
    const moved = lyricPointer.moved
    const pointerId = lyricPointer.id
    lyricPointer = null
    if (currentTarget) {
      try {
        currentTarget.releasePointerCapture?.(pointerId)
      } catch {
        // 指针捕获可能已被浏览器释放
      }
    }
    if (!moved) return
    scrubbing.value = false
    scrubPending.value = true
    markDragEnded()
    scheduleScrubTimeout()
  }

  function finishLyricPointer(event) {
    finishLyricScrub(event?.pointerId, event?.currentTarget)
  }

  function findTouch(touchList, id) {
    for (let i = 0; i < touchList.length; i += 1) {
      if (touchList[i].identifier === id) return touchList[i]
    }
    return null
  }

  function onLyricTouchStart(event) {
    if ('PointerEvent' in window || !fullLyric.value || event.touches.length !== 1) return
    const touch = event.touches[0]
    startLyricScrub(touch.identifier, touch.clientY)
  }

  function onLyricTouchMove(event) {
    if ('PointerEvent' in window || !lyricPointer) return
    const touch = findTouch(event.touches, lyricPointer.id)
    if (touch) moveLyricScrub(touch.identifier, touch.clientY, event)
  }

  function finishLyricTouch(event) {
    if ('PointerEvent' in window || !lyricPointer) return
    const touch = findTouch(event.changedTouches, lyricPointer.id)
    if (touch) finishLyricScrub(touch.identifier, event.currentTarget)
  }

  function cancelScrub() {
    clearScrubTimer()
    if (lyricPointer) {
      try {
        lyricBox.value?.releasePointerCapture?.(lyricPointer.id)
      } catch {
        // 忽略释放失败
      }
    }
    lyricPointer = null
    scrubbing.value = false
    scrubPending.value = false
    scrubTime.value = 0
    suppressClickAfterDrag = false
    if (suppressClickTimer) {
      clearTimeout(suppressClickTimer)
      suppressClickTimer = null
    }
  }

  function confirmScrub() {
    if (!scrubPending.value || !player.current) return
    const hash = player.current.hash
    const duration = player.duration || scrubTime.value
    const target = Math.max(0, Math.min(duration, scrubTime.value))
    cancelScrub()
    if (player.current?.hash !== hash) return
    seek(target)
    nextTick(scrollActiveLyric)
  }

  // 全屏歌词时保持屏幕常亮，切回后台会自动释放
  async function requestWakeLock() {
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return
    if (wakeLock) return
    try {
      wakeLock = await navigator.wakeLock.request('screen')
      wakeLock.addEventListener('release', () => {
        wakeLock = null
      })
    } catch {
      // 不支持或申请被拒时忽略
    }
  }

  async function releaseWakeLock() {
    if (!wakeLock) return
    try {
      await wakeLock.release()
    } catch {
      // 释放失败时忽略
    }
    wakeLock = null
  }

  function handleVisibilityChange() {
    if (document.visibilityState === 'hidden') {
      cancelScrub()
      return
    }
    if (fullLyric.value) requestWakeLock()
  }

  function handleLyricKeydown(event) {
    if (!fullLyric.value) return
    if (event.key === 'Escape') {
      event.preventDefault()
      if (scrubVisible.value) {
        cancelScrub()
        nextTick(scrollActiveLyric)
      } else {
        setFullLyric(false)
      }
      return
    }
    if (event.key === 'Enter') {
      if (scrubPending.value) {
        event.preventDefault()
        confirmScrub()
      }
      return
    }
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    if (!player.duration) return
    event.preventDefault()
    const step = event.shiftKey ? 15 : 5
    if (!scrubVisible.value) {
      scrubTime.value = player.currentTime || 0
      scrubPending.value = true
    }
    const next = scrubTime.value + (event.key === 'ArrowUp' ? step : -step)
    scrubTime.value = Math.max(0, Math.min(player.duration, next))
    scrubbing.value = false
    scheduleScrubTimeout()
  }

  function handlePopState() {
    if (!lyricHistoryPushed) return
    lyricHistoryPushed = false
    setFullLyric(false)
  }

  function setFullLyric(value) {
    if (value === fullLyric.value) return
    if (value) {
      fullLyric.value = true
      requestWakeLock()
      if (!lyricHistoryPushed) {
        history.pushState({ ...history.state, kgLyricFull: true }, '')
        lyricHistoryPushed = true
      }
    } else {
      cancelScrub()
      fullLyric.value = false
      releaseWakeLock()
      if (lyricHistoryPushed) {
        lyricHistoryPushed = false
        history.back()
      }
    }
    nextTick(scrollActiveLyric)
  }

  watch(
    () => player.current?.hash,
    () => {
      if (!player.current) {
        if (fullLyric.value) setFullLyric(false)
        cancelScrub()
        return
      }
      if (scrubVisible.value) {
        cancelScrub()
        nextTick(scrollActiveLyric)
      }
    }
  )

  function onLyricBlankClick() {
    if (consumeClickAfterDrag()) return
    if (scrubVisible.value) {
      cancelScrub()
      nextTick(scrollActiveLyric)
      return
    }
    setFullLyric(!fullLyric.value)
  }

  function onLyricLineClick() {
    if (consumeClickAfterDrag()) return
    if (!fullLyric.value) {
      setFullLyric(true)
      return
    }
    if (scrubVisible.value) {
      cancelScrub()
      nextTick(scrollActiveLyric)
    }
  }


  onMounted(() => {
    if (window.history.state?.kgLyricFull) {
      try {
        const state = { ...window.history.state }
        delete state.kgLyricFull
        history.replaceState(state, '')
      } catch {
        // 忽略历史状态清理失败
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    window.addEventListener('popstate', handlePopState)
    window.addEventListener('keydown', handleLyricKeydown)
  })

  onUnmounted(() => {
    clearScrubTimer()
    cancelAnimationFrame(lyricScrollRaf)
    lyricScrollRaf = 0
    if (lyricHistoryPushed) {
      lyricHistoryPushed = false
      try {
        const state = { ...history.state }
        delete state.kgLyricFull
        history.replaceState(state, '')
      } catch {
        // 忽略历史状态清理失败
      }
    }
    document.removeEventListener('visibilitychange', handleVisibilityChange)
    window.removeEventListener('popstate', handlePopState)
    window.removeEventListener('keydown', handleLyricKeydown)
    releaseWakeLock()
  })

  return {
    fullLyric,
    scrubbing,
    scrubPending,
    scrubVisible,
    scrubTime,
    previewLyricIndex,
    activeLyricIndex,
    scrubLabel,
    setFullLyric,
    onLyricBlankClick,
    onLyricLineClick,
    onLyricPointerDown,
    onLyricPointerMove,
    finishLyricPointer,
    onLyricTouchStart,
    onLyricTouchMove,
    finishLyricTouch,
    confirmScrub,
  }
}
