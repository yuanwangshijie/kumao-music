import { reactive } from 'vue'
import { api, auth } from './api.js'
import { showToast } from './toast.js'

export const likeState = reactive({
  hashes: new Set(),
  fileids: {},
  listid: '',
})

let loadPromise = null
let loadUserId = ''
let stateUserId = ''
let playlistsRequest = null
const toggling = new Set()

function isCurrentUser(userId) {
  return Boolean(auth.token && auth.userid && auth.userid === userId)
}

export function getMyPlaylists() {
  const userId = auth.userid
  if (playlistsRequest?.userId === userId) return playlistsRequest.promise
  const entry = { userId, promise: null }
  const clearEntry = () => {
    if (playlistsRequest === entry) playlistsRequest = null
  }
  entry.promise = api.myPlaylists().then(
    (value) => {
      clearEntry()
      return value
    },
    (error) => {
      clearEntry()
      throw error
    }
  )
  playlistsRequest = entry
  return entry.promise
}

export async function loadLikes() {
  if (!auth.token || !auth.userid) {
    loadPromise = null
    loadUserId = ''
    stateUserId = ''
    likeState.hashes = new Set()
    likeState.fileids = {}
    likeState.listid = ''
    return
  }
  const userId = auth.userid
  if (stateUserId !== userId) {
    stateUserId = userId
    likeState.hashes = new Set()
    likeState.fileids = {}
    likeState.listid = ''
  }
  if (loadPromise && loadUserId === userId) return loadPromise
  loadUserId = userId
  const promise = (async () => {
    try {
      const result = await getMyPlaylists()
      if (!isCurrentUser(userId)) return
      const liked = result.liked
      if (!liked) return
      const songs = await api.playlistSongs(liked.id, 200)
      if (!isCurrentUser(userId)) return
      likeState.listid = liked.listid || ''
      likeState.hashes = new Set(songs.map((song) => song.hash))
      likeState.fileids = {}
      for (const song of songs) likeState.fileids[song.hash] = song.fileid || 0
    } catch {
      // 离线或请求失败时保留现有状态
    } finally {
      if (loadUserId === userId) {
        loadPromise = null
        loadUserId = ''
      }
    }
  })()
  loadPromise = promise
  return promise
}

export function isLiked(hash) {
  return likeState.hashes.has(hash)
}

export async function toggleLike(song) {
  if (!song?.hash) return
  if (!auth.token || !auth.userid) {
    showToast('请先登录')
    return
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    showToast('离线状态无法操作')
    return
  }
  const userId = auth.userid
  const togglingKey = `${userId}:${song.hash}`
  if (toggling.has(togglingKey)) return
  toggling.add(togglingKey)
  try {
    if (!likeState.listid) await loadLikes()
    if (!isCurrentUser(userId)) return
    if (!likeState.listid) {
      showToast('未找到「我喜欢」歌单')
      return
    }
    const liked = likeState.hashes.has(song.hash)
    const listid = likeState.listid
    try {
      if (liked) {
        const fileid = song.fileid || likeState.fileids[song.hash]
        if (!fileid) {
          showToast('缺少歌曲信息，无法取消喜欢')
          return
        }
        await api.removeLike({ ...song, fileid }, listid)
        if (!isCurrentUser(userId)) return
        likeState.hashes.delete(song.hash)
        showToast('已取消喜欢')
      } else {
        await api.addLike(song, listid)
        if (!isCurrentUser(userId)) return
        likeState.hashes.add(song.hash)
        showToast('已添加到我喜欢')
      }
    } catch (error) {
      showToast(error.message)
    }
  } finally {
    toggling.delete(togglingKey)
  }
}
