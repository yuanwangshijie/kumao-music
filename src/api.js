import { reactive } from 'vue'
import { fixImg, parseLrc, toArtistSearchItem, toPlaylistSearchItem, toSong } from './utils.js'
import { showToast } from './toast.js'
import { CONFIG } from './config.js'

const BASE = CONFIG.apiBase

export class ApiError extends Error {
  constructor(message, { code, status, offline = false, aborted = false } = {}) {
    super(message)
    this.name = 'ApiError'
    if (code !== undefined) this.code = code
    if (status !== undefined) this.status = status
    this.offline = offline
    this.aborted = aborted
  }
}

export const auth = reactive({
  token: localStorage.getItem('kg_token') || '',
  userid: localStorage.getItem('kg_userid') || '',
  t1: localStorage.getItem('kg_t1') || '',
})

export const QUALITIES = [
  { value: 128, label: '标准', desc: '128kbps' },
  { value: 320, label: '高品', desc: '320kbps' },
  { value: 'flac', label: '无损', desc: 'FLAC' },
]

export function loadQuality() {
  const saved = localStorage.getItem('kg_quality')
  if (saved === 'flac') return 'flac'
  const value = Number(saved)
  return value === 320 || value === 128 ? value : 128
}

function loadAutoCache() {
  return localStorage.getItem('kg_auto_cache') === '1'
}

export const settings = reactive({
  quality: loadQuality(),
  autoCache: loadAutoCache(),
})

export function setQuality(value) {
  settings.quality = value
  localStorage.setItem('kg_quality', String(value))
}

export function setAutoCache(value) {
  settings.autoCache = Boolean(value)
  localStorage.setItem('kg_auto_cache', settings.autoCache ? '1' : '0')
}

export function persistAuth(data) {
  auth.token = data.token
  auth.userid = String(data.userid)
  if (data.t1) auth.t1 = data.t1
  localStorage.setItem('kg_token', auth.token)
  localStorage.setItem('kg_userid', auth.userid)
  if (data.t1) localStorage.setItem('kg_t1', auth.t1)
}

let dfid = localStorage.getItem('kg_dfid') || ''

function createDevice() {
  const hex = (n) =>
    Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('')
  const data = {
    guid: `${hex(8)}-${hex(4)}-4${hex(3)}-${'89ab'[Math.floor(Math.random() * 4)]}${hex(3)}-${hex(12)}`,
    dev: Array.from(
      { length: 10 },
      () => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'[Math.floor(Math.random() * 36)]
    ).join(''),
    mac: '02:00:00:00:00:00',
    mid: String(Date.now()) + String(Math.floor(Math.random() * 1e9)).padStart(9, '0'),
  }
  localStorage.setItem('kg_device', JSON.stringify(data))
  return data
}

const device = (() => {
  try {
    const saved = JSON.parse(localStorage.getItem('kg_device') || 'null')
    if (saved?.guid) return saved
  } catch {
    // 设备信息损坏时重新生成
  }
  return createDevice()
})()

const ERROR_TEXT = {
  20002: '请先登录',
  20010: '请求参数错误',
  20020: '验证码错误或已过期',
  20028: '账号被风控，请稍后再试',
  51002: '登录已失效，请重新登录',
  131001: '今天已经领过了',
}

function query(params) {
  if (!params) return ''
  const str = Object.entries(params)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&')
  return str ? `?${str}` : ''
}

async function request(path, { method = 'GET', params, body, signal } = {}) {
  const headers = {}
  const parts = []
  if (auth.token) parts.push(`token=${auth.token}`)
  if (auth.userid) parts.push(`userid=${auth.userid}`)
  if (dfid) parts.push(`dfid=${dfid}`)
  if (auth.t1) parts.push(`t1=${auth.t1}`)
  if (device.mid) parts.push(`KUGOU_API_MID=${device.mid}`)
  if (device.guid) parts.push(`KUGOU_API_GUID=${device.guid}`)
  if (device.dev) parts.push(`KUGOU_API_DEV=${device.dev}`)
  if (device.mac) parts.push(`KUGOU_API_MAC=${device.mac}`)
  if (parts.length) headers.Authorization = parts.join(';')
  if (body) headers['Content-Type'] = 'application/json'

  // 服务端缓存不区分 POST 请求体，加时间戳避免翻页/换场景命中旧结果
  const finalParams = method === 'POST' ? { ...params, _t: Date.now() } : params

  let res
  const nativeAbort =
    typeof AbortController !== 'undefined' && !AbortController.__kumaoPolyfill
  const controller = new AbortController()
  let rejectTimeout = null
  const timeoutPromise = nativeAbort
    ? null
    : new Promise((_, reject) => {
        rejectTimeout = reject
      })
  const timer = setTimeout(() => {
    if (nativeAbort) controller.abort()
    else rejectTimeout?.(Object.assign(new Error('timeout'), { name: 'AbortError' }))
  }, CONFIG.requestTimeout)
  const onExternalAbort = () => {
    if (nativeAbort) controller.abort()
    else {
      controller.abort()
      rejectTimeout?.(Object.assign(new Error('aborted'), { name: 'AbortError' }))
    }
  }
  if (signal?.aborted) onExternalAbort()
  signal?.addEventListener('abort', onExternalAbort, { once: true })
  try {
    const fetchPromise = fetch(BASE + path + query(finalParams), {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    })
    res = await (timeoutPromise ? Promise.race([fetchPromise, timeoutPromise]) : fetchPromise)
  } catch (err) {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onExternalAbort)
    const aborted = Boolean(signal?.aborted)
    const offline = !aborted && typeof navigator !== 'undefined' && navigator.onLine === false
    const error = new ApiError(
      aborted
        ? '请求已取消'
        : offline
          ? '当前无网络，已进入离线模式'
          : err?.name === 'AbortError'
            ? '请求超时，请稍后重试'
            : '无法连接 API 服务，请确认已启动 npm run api',
      { offline, aborted }
    )
    throw error
  }

  const json = await res.json().catch(() => null)
  clearTimeout(timer)
  signal?.removeEventListener('abort', onExternalAbort)
  if (!json) throw new ApiError(`服务异常 (${res.status})`, { status: res.status })
  if (res.status >= 400 && json.status !== 0) {
    throw new ApiError(json.error_msg || `服务异常 (${res.status})`, { status: res.status })
  }
  const code = Number(json.error_code)
  if (code === 20028) throw new ApiError(ERROR_TEXT[20028], { code })
  if (json.status === 0 && code) {
    const detail = typeof json.data === 'string' ? json.data : ''
    throw new ApiError(detail || ERROR_TEXT[code] || json.error_msg || `请求失败 (${code})`, { code })
  }
  return json
}

let devicePromise = null

export async function ensureDevice() {
  if (dfid) return
  if (!devicePromise) {
    const clearDevice = () => {
      devicePromise = null
    }
    devicePromise = request('/register/dev').then(
      (json) => {
        dfid = json?.data?.dfid || ''
        if (dfid) localStorage.setItem('kg_dfid', dfid)
        clearDevice()
      },
      () => {
        // 设备注册失败不阻塞匿名浏览
        clearDevice()
      }
    )
  }
  return devicePromise
}

export function logout() {
  auth.token = ''
  auth.userid = ''
  auth.t1 = ''
  localStorage.removeItem('kg_token')
  localStorage.removeItem('kg_userid')
  localStorage.removeItem('kg_t1')
}

export function todayKey() {
  return new Date()
    .toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
    .replace(/\//g, '-')
}

async function fetchSongUrl(song, quality) {
  const json = await request('/song/url', {
    params: {
      hash: song.hash,
      album_id: song.albumId || 0,
      album_audio_id: song.audioId || 0,
      quality,
      // /song/url 是 GET，服务端缓存不区分登录态，不加时间戳会命中登录前的空结果
      _t: Date.now(),
    },
  })
  return {
    url: json.url?.[0] || json.data?.url?.[0] || json.backupUrl?.[0] || '',
    status: json.status,
    suffix: `${json.trans_param?.songname_suffix || ''}`,
  }
}

function playDeniedMessage(info) {
  if (!auth.token) return '请先登录后再播放该歌曲'
  if (info.status === 3) {
    if (info.suffix.includes('片段')) return '该歌曲仅提供片段试听，需要酷狗会员或数字专辑'
    return '该歌曲需要酷狗会员或数字专辑才能播放'
  }
  return '该歌曲暂无播放权限'
}

let fallbackNotified = false

async function songUrl(song) {
  if (!auth.token) throw new Error('请先登录')
  const quality = settings.quality
  let result = await fetchSongUrl(song, quality)
  if (!result.url && quality !== 128) {
    result = await fetchSongUrl(song, 128)
    if (result.url && !fallbackNotified) {
      fallbackNotified = true
      showToast('当前音质不可用，已回退为标准音质')
    }
  }
  if (!result.url) throw new Error(playDeniedMessage(result))
  return result.url
}

async function lyric(song) {
  const search = await request('/search/lyric', {
    params: { hash: song.hash, duration: song.duration || 0 },
  })
  const candidates = (search.candidates || [])
    .filter((item) => item?.id && item?.accesskey)
    .slice(0, 3)
  for (const candidate of candidates) {
    try {
      const json = await request('/lyric', {
        params: { id: candidate.id, accesskey: candidate.accesskey, decode: 1, fmt: 'lrc' },
      })
      const lines = parseLrc(json.decodeContent || '')
      if (lines.length) return lines
    } catch {
      // 当前候选歌词失败时尝试下一个候选
    }
  }
  return []
}

export const api = {
  async qrKey() {
    const json = await request('/login/qr/key', { params: { type: 'web' } })
    return { key: json.data?.qrcode, img: json.data?.qrcode_img }
  },

  async qrCheck(key) {
    const json = await request('/login/qr/check', { params: { key } })
    const data = json.data || {}
    if (data.status === 4 && data.token && data.userid) persistAuth(data)
    return data.status
  },

  sendCode: (mobile) => request('/captcha/sent', { method: 'POST', body: { mobile } }),

  async cellphoneLogin(mobile, code) {
    const json = await request('/login/cellphone', { method: 'POST', body: { mobile, code } })
    const data = json.data || {}
    if (!data.token || !data.userid) throw new Error('登录失败，请检查验证码')
    persistAuth(data)
    return data
  },

  userDetail: () =>
    request('/user/detail', { params: { userid: auth.userid, _t: Date.now() } }).then((j) => j.data),

  ranks: () =>
    request('/rank/list').then((j) =>
      (j.data?.info || []).map((r) => ({
        id: r.rankid,
        title: r.rankname,
        cover: fixImg(r.img_9 || r.imgurl),
      }))
    ),

  rankSongs: (rankid, options = {}) =>
    request('/rank/audio', {
      method: 'POST',
      body: { rankid, pagesize: 50 },
      signal: options.signal,
    }).then((j) => (j.data?.songlist || []).map(toSong).filter((s) => s.hash)),

  playlistSongs: (id, pagesize = 200, options = {}) =>
    request('/playlist/track/all', {
      params: { id, pagesize, _t: Date.now() },
      signal: options.signal,
    }).then((j) => (j.data?.songs || []).map(toSong).filter((s) => s.hash)),

  myPlaylists: () =>
    request('/user/playlist', { method: 'POST', body: { pagesize: 200 } }).then((j) => {
      const items = (j.data?.info || [])
        .filter(
          (p) => String(p.list_create_userid) === auth.userid || p.name === '我喜欢'
        )
        .map((p) => ({
          id: p.list_create_gid || p.global_collection_id || p.listid,
          listid: p.listid,
          name: p.name || '未命名歌单',
          cover: fixImg(p.pic || p.imgurl || ''),
          count: p.songcount || p.count || 0,
        }))
      return {
        liked: items.find((p) => p.name === '我喜欢') || null,
        playlists: items.filter((p) => p.name !== '我喜欢'),
      }
    }),

  search: (keywords, page = 1, options = {}) =>
    request('/search', {
      params: { keywords, type: 'song', page, pagesize: 20 },
      signal: options.signal,
    }).then((j) => ({
      total: j.data?.total || 0,
      songs: (j.data?.lists || []).map(toSong).filter((s) => s.hash),
    })),

  searchPlaylists: (keywords, page = 1, options = {}) =>
    request('/search', {
      params: { keywords, type: 'special', page, pagesize: 12 },
      signal: options.signal,
    }).then((j) => ({
      total: j.data?.total || 0,
      playlists: (j.data?.lists || []).map(toPlaylistSearchItem).filter(Boolean),
    })),

  searchArtists: (keywords, page = 1, options = {}) =>
    request('/search', {
      params: { keywords, type: 'author', page, pagesize: 12 },
      signal: options.signal,
    }).then((j) => ({
      total: j.data?.total || 0,
      artists: (j.data?.lists || []).map(toArtistSearchItem).filter(Boolean),
    })),

  hotSearch: () =>
    request('/search/hot', { params: { _t: Date.now() } }).then((j) =>
      (j.data?.list?.[0]?.keywords || []).map((item) => item.keyword).filter(Boolean).slice(0, 10)
    ),

  searchSuggest: (keywords, options = {}) =>
    request('/search/suggest', {
      params: { keywords, _t: Date.now() },
      signal: options.signal,
    }).then((j) =>
      (j.data?.[0]?.RecordDatas || []).map((item) => item.HintInfo).filter(Boolean).slice(0, 8)
    ),

  songUrl,
  lyric,

  musicComments: (song, page = 1, pagesize = 20, options = {}) =>
    request('/comment/music', {
      method: 'POST',
      params: {
        mixsongid: song.trackId || song.audioId,
        hash: song.hash,
        childrenid: song.trackId || song.audioId,
        page,
        pagesize,
      },
      signal: options.signal,
    }).then((j) => {
      if (j.status !== 1) throw new Error(j.msg || '评论加载失败')
      return {
        total: j.count || 0,
        comments: (j.list || []).map((c) => ({
          id: c.id,
          user: c.user_name || '匿名',
          pic: c.user_pic || '',
          content: c.content || '',
          time: c.addtime || '',
          likes: c.like?.count || 0,
          replyCount: c.reply_num || 0,
        })),
      }
    }),

  commentReplies: (song, commentId, page = 1, pagesize = 10, options = {}) =>
    request('/comment/floor', {
      method: 'POST',
      params: {
        special_id: song.trackId || song.audioId,
        tid: commentId,
        mixsongid: song.trackId || song.audioId,
        page,
        pagesize,
      },
      signal: options.signal,
    }).then((j) => {
      if (j.status !== 1) throw new Error(j.msg || '回复加载失败')
      return {
        total: j.comments_num || 0,
        replies: (j.list || []).map((r) => ({
          id: r.id || r.tid,
          user: r.user_name || '匿名',
          content: r.content || '',
          likes: r.like?.count || 0,
        })),
      }
    }),

  aiFreeScenes: () =>
    request('/ai/free/scene').then((j) =>
      (j.data?.scenes || []).map((scene) => ({
        id: scene.scene_id,
        name: scene.scene_name,
        tagid: Number(scene.tagid),
      }))
    ),

  aiFreeRecommend: (page = 1, pagesize = 5) =>
    request('/ai/free/recommend', { method: 'POST', body: { page, pagesize, source: 2 } }).then(
      (j) => ({
        songs: (j.data?.list || []).map(toSong).filter((s) => s.hash).slice(0, pagesize),
      })
    ),

  aiFreeSceneSongs: (tagid, pagesize = 5) =>
    request('/ai/free/scene/song', {
      method: 'POST',
      params: { tagid, pagesize },
      body: { pagesize },
    }).then((j) => ({
      songs: (j.data?.list || []).map(toSong).filter((s) => s.hash).slice(0, pagesize),
      isEnd: j.data?.is_end === 1,
    })),

  aiFreeRadioSongs: (mode = 'normal', options = {}) => {
    const action = options.action === 'play' ? 'play' : 'login'
    const body = { mode, action }
    if (action === 'play') {
      body.hash = options.hash || ''
      body.songid = options.songid || 0
      body.playtime = Math.max(0, Math.floor(Number(options.playtime) || 0))
      body.remain_songcnt = Math.max(0, Math.floor(Number(options.remainSongCount) || 0))
      if (options.curMark) body.cur_mark = options.curMark
      if (options.isOverplay) body.is_overplay = 1
    }
    return request('/ai/free/radio/song', { method: 'POST', body }).then((j) => ({
      songs: (j.data?.song_list || []).map(toSong).filter((s) => s.hash).slice(0, 5),
      curMark: j.data?.cur_mark || '',
    }))
  },

  signIn: () => request('/youth/vip', { method: 'POST' }),
  dayVip: () => request('/youth/day/vip', { method: 'POST', params: { receive_day: todayKey() } }),
  upgradeVip: () => request('/youth/day/vip/upgrade', { method: 'POST' }),

  addLike: (song, listid) =>
    request('/playlist/tracks/add', {
      method: 'POST',
      body: {
        listid,
        data: `${song.singer || ''} - ${song.name}|${song.hash}`.replace(/,/g, ''),
      },
    }),

  removeLike: (song, listid) =>
    request('/playlist/tracks/del', {
      method: 'POST',
      body: { listid, fileids: String(song.fileid || 0) },
    }),

  sendComment: (song, content) =>
    request('/comment/music/send', {
      method: 'POST',
      body: {
        content,
        mixsongid: song.trackId || song.audioId,
        special_id: song.trackId || song.audioId,
        name: `${song.singer || ''} - ${song.name}`,
      },
    }),
}
