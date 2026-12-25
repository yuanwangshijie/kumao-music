import { CONFIG, mediaProxyUrl } from './config.js'

export function fixImg(url, size = 240) {
  if (!url) return ''
  const src = String(url).replace('{size}', size)
  // 酷狗图片是 http，App WebView 会拦明文/混合内容，走同源代理
  return src.startsWith('http://') ? mediaProxyUrl(src) : src
}

export function fmtSize(bytes) {
  if (!bytes) return '0 B'
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

export function fmtDuration(ms) {
  const total = Math.floor((ms || 0) / 1000)
  const m = Math.floor(total / 60)
  const s = String(total % 60).padStart(2, '0')
  return `${m}:${s}`
}

function normalizeDuration(value) {
  const duration = Number(value)
  if (!Number.isFinite(duration) || duration <= 0) return 0
  return duration < 10000 ? duration * 1000 : duration
}

function calcDuration(raw, audioInfo) {
  const duration = normalizeDuration(
    raw.Duration ??
      raw.duration ??
      raw.timelen ??
      raw.timelength ??
      raw.time_length ??
      raw.timelength_128 ??
      raw.timelength_320 ??
      raw.timelength_flac ??
      audioInfo.timelength ??
      audioInfo.duration ??
      audioInfo.time_length
  )
  if (duration) return duration
  // AI 推荐等接口没有时长时间，用 128k 文件大小除以码率估算
  const related128 = (raw.relate_goods || []).find((item) => Number(item.bitrate) === 128)
  const size128 = Number(
    audioInfo.filesize_128 ||
      audioInfo.filesize ||
      raw.filesize_128 ||
      raw.filesize ||
      raw.file_size ||
      raw.size ||
      raw.FileSize ||
      related128?.size ||
      0
  )
  if (size128 > 0) return Math.round((size128 / 16000) * 1000)
  return 0
}

// 各接口字段命名不同，统一成播放器需要的结构
/**
 * @param {object} raw
 * @returns {import('./types').Song}
 */
export function toSong(raw = {}) {
  const full = raw.name || raw.filename || ''
  let name = raw.SongName || raw.songname || raw.song_name || full
  let singer =
    raw.SingerName ||
    raw.author_name ||
    (raw.authors || []).map((a) => a.author_name).filter(Boolean).join(' / ') ||
    (raw.singerinfo || []).map((s) => s.name).filter(Boolean).join(' / ') ||
    ''

  if (!singer && full.includes(' - ')) {
    const i = full.indexOf(' - ')
    singer = full.slice(0, i)
    if (!raw.SongName && !raw.songname) name = full.slice(i + 3)
  }

  const audioInfo = raw.audio_info || {}

  return {
    hash:
      raw.FileHash ||
      raw.hash ||
      raw.hash_128 ||
      audioInfo.hash_128 ||
      audioInfo.hash_320 ||
      audioInfo.hash_flac ||
      '',
    name: name || '未知歌曲',
    singer: singer || '未知歌手',
    album: raw.AlbumName || raw.album_name || raw.album_info?.album_name || '',
    albumId: raw.AlbumID || raw.album_id || raw.ori_album_id || 0,
    audioId:
      raw.album_audio_id ||
      raw.Audioid ||
      raw.audioid ||
      raw.mixsongid ||
      raw.add_mixsongid ||
      raw.audio_id ||
      0,
    trackId: raw.audio_id || raw.Audioid || raw.audioid || raw.album_audio_id || 0,
    fileid: raw.fileid || raw.FileId || raw.file_id || 0,
    cover:
      raw.Image ||
      raw.album_cover ||
      raw.trans_param?.union_cover ||
      raw.album_info?.sizable_cover ||
      '',
    duration: calcDuration(raw, audioInfo),
  }
}

export function toPlaylistSearchItem(raw = {}) {
  const id = raw.global_collection_id || raw.gid || raw.specialid || raw.special_id
  if (!id) return null
  return {
    id,
    title: raw.specialname || raw.name || '未命名歌单',
    cover: fixImg(raw.img || raw.imgurl || ''),
    nickname: raw.nickname || raw.username || '酷狗用户',
    count: Number(raw.song_count || raw.songcount || raw.count) || 0,
  }
}

export function toArtistSearchItem(raw = {}) {
  const id = raw.AuthorId || raw.authorid || raw.author_id || raw.singerid
  const name = raw.AuthorName || raw.author_name || raw.singername || raw.name
  if (!id || !name) return null
  return {
    id,
    name,
    avatar: fixImg(raw.Avatar || raw.author_avatar || raw.Image || ''),
    count: Number(raw.AudioCount || raw.audio_count || raw.song_count) || 0,
  }
}

/**
 * 在按时间排序的歌词中查找当前时间对应的行索引
 * @param {import('./types').LyricLine[]} lines
 * @param {number} time 秒
 * @returns {number}
 */
export function findLyricIndex(lines, time) {
  let index = -1
  let lo = 0
  let hi = lines.length - 1
  const target = time + CONFIG.lyricOffset
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (lines[mid].time <= target) {
      index = mid
      lo = mid + 1
    } else {
      hi = mid - 1
    }
  }
  return index
}

export function parseLrc(text) {
  if (!text) return []
  const lines = []
  for (const line of text.split('\n')) {
    const tags = []
    const matcher = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g
    let match
    while ((match = matcher.exec(line))) tags.push(match)
    if (!tags.length) continue
    const content = line.replace(/\[[^\]]*\]/g, '').trim()
    if (!content) continue
    for (const t of tags) {
      const frac = t[3] ? Number(`0.${t[3]}`) : 0
      lines.push({ time: Number(t[1]) * 60 + Number(t[2]) + frac, text: content })
    }
  }
  return lines.sort((a, b) => a.time - b.time)
}
