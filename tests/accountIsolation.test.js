import test from 'node:test'
import assert from 'node:assert/strict'

const storage = new Map()
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, String(value)),
  removeItem: (key) => storage.delete(key),
}

const { api, auth } = await import('../src/api.js')
const { likeState, loadLikes } = await import('../src/likes.js')

test('账号切换时不会复用旧账号请求或写入旧账号喜欢状态', async () => {
  let resolveA
  let resolveB
  const playlistsA = new Promise((resolve) => (resolveA = resolve))
  const playlistsB = new Promise((resolve) => (resolveB = resolve))
  const originalPlaylists = api.myPlaylists
  const originalPlaylistSongs = api.playlistSongs
  api.myPlaylists = () => (auth.userid === 'A' ? playlistsA : playlistsB)
  api.playlistSongs = async (id) => [{ hash: `${id}-song`, fileid: id === 'list-b' ? 2 : 1 }]

  try {
    auth.token = 'token-a'
    auth.userid = 'A'
    const pendingA = loadLikes()

    auth.token = 'token-b'
    auth.userid = 'B'
    const pendingB = loadLikes()
    resolveB({ liked: { id: 'list-b', listid: 'b' } })
    await pendingB
    assert.equal(likeState.listid, 'b')
    assert.equal(likeState.hashes.has('list-b-song'), true)

    resolveA({ liked: { id: 'list-a', listid: 'a' } })
    await pendingA
    assert.equal(likeState.listid, 'b')
    assert.equal(likeState.hashes.has('list-b-song'), true)
    assert.equal(likeState.hashes.has('list-a-song'), false)
  } finally {
    api.myPlaylists = originalPlaylists
    api.playlistSongs = originalPlaylistSongs
    auth.token = ''
    auth.userid = ''
    await loadLikes()
  }
})
