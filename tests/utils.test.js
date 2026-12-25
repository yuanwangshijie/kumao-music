import test from 'node:test'
import assert from 'node:assert/strict'
import {
  findLyricIndex,
  fixImg,
  fmtDuration,
  fmtSize,
  parseLrc,
  toArtistSearchItem,
  toPlaylistSearchItem,
  toSong,
} from '../src/utils.js'
import { CONFIG, mediaProxyUrl } from '../src/config.js'

test('parseLrc 解析多时间标签并排序', () => {
  const lines = parseLrc('[00:10.50][00:02.50]副歌\n[00:05.25]主歌\n[ti:标题]')
  assert.deepEqual(lines, [
    { time: 2.5, text: '副歌' },
    { time: 5.25, text: '主歌' },
    { time: 10.5, text: '副歌' },
  ])
})

test('findLyricIndex 返回当前时间之前的最后一行', () => {
  const lines = [
    { time: 1, text: 'a' },
    { time: 3, text: 'b' },
    { time: 8, text: 'c' },
  ]
  assert.equal(findLyricIndex(lines, 0), -1)
  assert.equal(findLyricIndex(lines, 1), 0)
  assert.equal(findLyricIndex(lines, 5), 1)
  assert.equal(findLyricIndex(lines, 100), 2)
  assert.equal(findLyricIndex([], 5), -1)
})

test('toSong 归一化字段并保留原始封面地址', () => {
  const song = toSong({
    FileHash: 'hash1',
    SongName: 'Song',
    SingerName: 'Singer',
    AlbumName: 'Album',
    Image: 'http://img.example.com/240/a.jpg',
    timelength: '180000',
    audio_info: { hash_128: 'h128' },
  })
  assert.equal(song.hash, 'hash1')
  assert.equal(song.name, 'Song')
  assert.equal(song.singer, 'Singer')
  assert.equal(song.album, 'Album')
  assert.equal(song.duration, 180000)
  assert.equal(song.cover, 'http://img.example.com/240/a.jpg')
})

test('toSong 支持歌单 timelen 字段与文件大小回退', () => {
  const timed = toSong({ hash: 'h1', name: 'Song', timelen: 301453 })
  assert.equal(timed.duration, 301453)

  const estimated = toSong({ hash: 'h2', name: 'Song', size: 4823865 })
  assert.equal(estimated.duration, 301492)

  const radio = toSong({ hash: 'h3', name: 'Song', time_length: 238, filesize_128: 3808900 })
  assert.equal(radio.duration, 238000)

  const search = toSong({ hash: 'h4', name: 'Song', Duration: 269 })
  assert.equal(search.duration, 269000)
})

test('fixImg 仅代理 http 地址', () => {
  assert.equal(fixImg(''), '')
  assert.equal(fixImg('https://a.com/x.jpg'), 'https://a.com/x.jpg')
  assert.equal(
    fixImg('http://a.com/{size}/x.jpg', 320),
    mediaProxyUrl('http://a.com/320/x.jpg')
  )
  assert.ok(fixImg('http://a.com/x.jpg').startsWith(`${CONFIG.mediaBase}/?url=`))
})

test('toPlaylistSearchItem 归一化歌单搜索结果', () => {
  const playlist = toPlaylistSearchItem({
    gid: 'collection_3_1_2_0',
    specialname: '周杰伦歌单',
    img: 'https://a.com/cover.jpg',
    nickname: '酷狗用户',
    song_count: '88',
  })
  assert.deepEqual(playlist, {
    id: 'collection_3_1_2_0',
    title: '周杰伦歌单',
    cover: 'https://a.com/cover.jpg',
    nickname: '酷狗用户',
    count: 88,
  })
  assert.equal(toPlaylistSearchItem({ specialid: 0 }), null)
})

test('toArtistSearchItem 归一化歌手搜索结果', () => {
  const artist = toArtistSearchItem({
    AuthorId: 3520,
    AuthorName: '周杰伦',
    Avatar: 'https://a.com/avatar.jpg',
    AudioCount: 1904,
  })
  assert.deepEqual(artist, {
    id: 3520,
    name: '周杰伦',
    avatar: 'https://a.com/avatar.jpg',
    count: 1904,
  })
  assert.equal(toArtistSearchItem({ AuthorId: 0, AuthorName: '无效歌手' }), null)
})

test('时间与大小格式化', () => {
  assert.equal(fmtDuration(65000), '1:05')
  assert.equal(fmtDuration(0), '0:00')
  assert.equal(fmtSize(0), '0 B')
  assert.equal(fmtSize(1024), '1 KB')
  assert.equal(fmtSize(1024 * 1024 * 2), '2.0 MB')
})
