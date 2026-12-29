import test from 'node:test'
import assert from 'node:assert/strict'
import { canCacheSong, isCacheRequestStale, selectEvictions } from '../src/services/offlinePolicy.js'
import { playMedia } from '../src/services/mediaPlayback.js'
import {
  mergeUniqueSongs,
  nextSequentialIndex,
  resolveResumeTime,
  shouldRefillQueue,
  shouldResumeTransientPause,
} from '../src/services/playbackSession.js'
import { nextThemeMode, resolveTheme, themeModeLabel } from '../src/services/themeMode.js'

test('canCacheSong 需要登录且未缓存/未缓存中', () => {
  assert.equal(canCacheSong({ hasToken: true, hash: 'h', cached: false, caching: false }), true)
  assert.equal(canCacheSong({ hasToken: false, hash: 'h', cached: false, caching: false }), false)
  assert.equal(canCacheSong({ hasToken: true, hash: '', cached: false, caching: false }), false)
  assert.equal(canCacheSong({ hasToken: true, hash: 'h', cached: true, caching: false }), false)
  assert.equal(canCacheSong({ hasToken: true, hash: 'h', cached: false, caching: true }), false)
})

test('selectEvictions 优先淘汰最旧数据并保留当前歌曲', () => {
  const items = [
    { hash: 'new', size: 50 },
    { hash: 'mid', size: 50 },
    { hash: 'old', size: 50 },
  ]
  const result = selectEvictions({ items, totalSize: 150, needed: 50, maxBytes: 150, keepHash: 'new' })
  assert.deepEqual(result.evicted, ['old'])
  assert.equal(result.remainingTotal, 100)
  const allKeep = selectEvictions({ items: [{ hash: 'only', size: 100 }], totalSize: 100, needed: 100, maxBytes: 150, keepHash: 'only' })
  assert.deepEqual(allKeep.evicted, [])
})

test('清空缓存或删除单曲后，进行中的缓存请求会被判定为过期', () => {
  const invalidatedHashes = new Set(['removed'])
  assert.equal(
    isCacheRequestStale({ generation: 2, currentGeneration: 2, hash: 'removed', invalidatedHashes }),
    true
  )
  assert.equal(
    isCacheRequestStale({ generation: 1, currentGeneration: 2, hash: 'kept', invalidatedHashes }),
    true
  )
  assert.equal(
    isCacheRequestStale({ generation: 2, currentGeneration: 2, hash: 'kept', invalidatedHashes }),
    false
  )
})

test('恢复进度只应用于对应歌曲并优先使用本次请求', () => {
  const recovery = { hash: 'a', time: 42 }
  const restored = { hash: 'a', time: 18 }
  assert.equal(resolveResumeTime('a', recovery, restored), 42)
  assert.equal(resolveResumeTime('a', null, restored), 18)
  assert.equal(resolveResumeTime('b', recovery, restored), 0)
  assert.equal(resolveResumeTime('a', { hash: 'a', time: -1 }), 0)
})

test('播放失败后的顺序回退会跳过失败歌曲并正确循环', () => {
  assert.equal(nextSequentialIndex(0, 3), 1)
  assert.equal(nextSequentialIndex(2, 3), 0)
  assert.equal(nextSequentialIndex(-1, 3), 0)
  assert.equal(nextSequentialIndex(0, 0), -1)
})

test('车机切歌后的短暂暂停状态会恢复，真实暂停和过期状态不会', () => {
  assert.equal(shouldResumeTransientPause({ wantPlaying: true, guardUntil: 3000, now: 1000 }), true)
  assert.equal(shouldResumeTransientPause({ wantPlaying: false, guardUntil: 3000, now: 1000 }), false)
  assert.equal(shouldResumeTransientPause({ wantPlaying: true, guardUntil: 3000, now: 3000 }), false)
})

test('推荐续队会保留已有歌曲并过滤批次内重复项', () => {
  const current = [{ hash: 'a' }, { hash: 'b' }]
  const merged = mergeUniqueSongs(current, [
    { hash: 'b' },
    { hash: 'c' },
    { hash: 'c' },
    { hash: 'd' },
  ])
  assert.deepEqual(
    merged.map((song) => song.hash),
    ['a', 'b', 'c', 'd']
  )
  assert.deepEqual(
    current.map((song) => song.hash),
    ['a', 'b']
  )
})

test('推荐续队会同时判断列表顺序与随机顺序的剩余歌曲', () => {
  assert.equal(shouldRefillQueue({ queueLength: 5, index: 0, mode: 'list' }), true)
  assert.equal(shouldRefillQueue({ queueLength: 5, index: 4, mode: 'single' }), false)
  assert.equal(shouldRefillQueue({ queueLength: 8, index: 2, mode: 'list' }), false)
  assert.equal(shouldRefillQueue({ queueLength: 8, index: 3, mode: 'list' }), true)
  assert.equal(
    shouldRefillQueue({
      queueLength: 8,
      index: 0,
      mode: 'shuffle',
      shuffleOrder: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'],
      currentHash: 'e',
    }),
    true
  )
  assert.equal(
    shouldRefillQueue({
      queueLength: 8,
      index: 0,
      mode: 'shuffle',
      shuffleOrder: ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'],
      currentHash: 'c',
    }),
    false
  )
})

test('旧浏览器 play() 返回 undefined 或直接抛错时不中断后续流程', async () => {
  let error
  assert.doesNotThrow(() => playMedia({ play: () => undefined }, (value) => (error = value)))
  assert.equal(error, undefined)

  const syncError = new Error('play failed')
  assert.doesNotThrow(() => playMedia({ play: () => { throw syncError } }, (value) => (error = value)))
  assert.equal(error, syncError)

  const rejected = new Error('not allowed')
  error = undefined
  await new Promise((resolve) => {
    playMedia({ play: () => Promise.reject(rejected) }, (value) => {
      error = value
      resolve()
    })
  })
  assert.equal(error, rejected)
})

test('主题模式循环与解析', () => {
  assert.equal(nextThemeMode('dark'), 'light')
  assert.equal(nextThemeMode('light'), 'system')
  assert.equal(nextThemeMode('system'), 'dark')
  assert.equal(resolveTheme('system', true), 'dark')
  assert.equal(resolveTheme('system', false), 'light')
  assert.equal(resolveTheme('light', true), 'light')
  assert.equal(themeModeLabel('system'), '跟随系统')
  assert.equal(themeModeLabel('unknown'), '跟随系统')
})

import {
  appendShuffleBatch,
  buildShuffleOrder,
  nextCycleOrder,
  orderQueueSongs,
  queueWindow,
  shuffleArray,
  trimPlayedOrder,
} from '../src/services/playOrder.js'

function seeded(values) {
  let i = 0
  return () => values[i++ % values.length]
}

test('shuffleArray 洗牌不修改原数组且元素完整', () => {
  const source = ['a', 'b', 'c', 'd']
  const result = shuffleArray(source, seeded([0.1, 0.5, 0.9]))
  assert.deepEqual([...result].sort(), [...source].sort())
  assert.deepEqual(source, ['a', 'b', 'c', 'd'])
})

test('buildShuffleOrder 当前歌曲置顶且其余不重复', () => {
  const order = buildShuffleOrder(['a', 'b', 'c', 'd'], 'c', seeded([0.2, 0.7, 0.4]))
  assert.equal(order[0], 'c')
  assert.equal(order.length, 4)
  assert.equal(new Set(order).size, 4)
  assert.deepEqual([...order].sort(), ['a', 'b', 'c', 'd'])
})

test('nextCycleOrder 新一轮首曲不与上一轮末曲相同', () => {
  for (const r of [0, 0.1, 0.5, 0.99]) {
    const order = nextCycleOrder(['a', 'b', 'c'], 'a', () => r)
    assert.equal(order.length, 3)
    assert.notEqual(order[0], 'a')
    assert.deepEqual([...order].sort(), ['a', 'b', 'c'])
  }
})

test('appendShuffleBatch 保持已有顺序并过滤新批次重复项', () => {
  const order = appendShuffleBatch(['a', 'b'], ['b', 'c', 'd'], () => 0.25)
  assert.deepEqual(order.slice(0, 2), ['a', 'b'])
  assert.equal(order.length, 4)
  assert.equal(new Set(order).size, 4)
  assert.deepEqual([...order.slice(2)].sort(), ['c', 'd'])
})

test('trimPlayedOrder 只裁掉超过上限的播放历史', () => {
  const result = trimPlayedOrder(['a', 'b', 'c', 'd', 'e', 'f', 'g'], 'g', 3)
  assert.deepEqual(result.removed, ['a', 'b', 'c'])
  assert.deepEqual(result.order, ['d', 'e', 'f', 'g'])
  assert.deepEqual(trimPlayedOrder(['a', 'b'], 'b', 3).removed, [])
})

test('orderQueueSongs 按实际随机顺序展示歌曲并保留遗漏项', () => {
  const songs = [{ hash: 'a' }, { hash: 'b' }, { hash: 'c' }]
  const ordered = orderQueueSongs(songs, ['c', 'a', 'missing'])
  assert.deepEqual(
    ordered.map((song) => song.hash),
    ['c', 'a', 'b']
  )
})

test('queueWindow 只展示当前歌曲和后续 4 首', () => {
  const songs = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((hash) => ({ hash }))
  assert.deepEqual(
    queueWindow(songs, 'c', 5).map((song) => song.hash),
    ['c', 'd', 'e', 'f', 'g']
  )
})

import { evaluatePlaybackHealth } from '../src/services/playbackWatchdog.js'

test('evaluatePlaybackHealth 卡顿判定与恢复策略', () => {
  const base = {
    playing: true,
    loading: false,
    paused: false,
    ended: false,
    offline: false,
    currentTime: 10,
    lastProgressAt: 1000,
    now: 8000,
    threshold: 6000,
  }
  assert.equal(evaluatePlaybackHealth(base), 'recover')
  assert.equal(evaluatePlaybackHealth({ ...base, now: 6000 }), 'ok')
  assert.equal(evaluatePlaybackHealth({ ...base, paused: true, now: 5000 }), 'resume')
  assert.equal(evaluatePlaybackHealth({ ...base, offline: true }), 'wait')
  assert.equal(evaluatePlaybackHealth({ ...base, loading: true }), 'wait')
  assert.equal(evaluatePlaybackHealth({ ...base, playing: false }), 'ok')
  assert.equal(evaluatePlaybackHealth({ ...base, ended: true }), 'ok')
})
