export function shuffleArray(list, rng = Math.random) {
  const result = [...list]
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

export function buildShuffleOrder(hashes, currentHash, rng = Math.random) {
  const rest = hashes.filter((hash) => hash !== currentHash)
  const order = shuffleArray(rest, rng)
  if (currentHash && hashes.includes(currentHash)) return [currentHash, ...order]
  return order
}

export function nextCycleOrder(hashes, lastHash, rng = Math.random) {
  const order = shuffleArray(hashes, rng)
  if (order.length > 1 && order[0] === lastHash) {
    let j = 1 + Math.floor(rng() * (order.length - 1))
    if (j >= order.length) j = 1
    ;[order[0], order[j]] = [order[j], order[0]]
  }
  return order
}

export function appendShuffleBatch(order, incoming, rng = Math.random) {
  const seen = new Set(order)
  const fresh = []
  for (const hash of incoming) {
    if (!hash || seen.has(hash)) continue
    seen.add(hash)
    fresh.push(hash)
  }
  return [...order, ...shuffleArray(fresh, rng)]
}

export function trimPlayedOrder(order, currentHash, historyLimit = 50) {
  const currentPosition = order.indexOf(currentHash)
  const removeCount = currentPosition > historyLimit ? currentPosition - historyLimit : 0
  return {
    order: removeCount ? order.slice(removeCount) : [...order],
    removed: removeCount ? order.slice(0, removeCount) : [],
  }
}

export function orderQueueSongs(songs, order) {
  const byHash = new Map(songs.map((song) => [song.hash, song]))
  const ordered = order.map((hash) => byHash.get(hash)).filter(Boolean)
  const included = new Set(order)
  for (const song of songs) {
    if (!included.has(song.hash)) ordered.push(song)
  }
  return ordered
}

export function queueWindow(songs, currentHash, limit = 5) {
  const position = songs.findIndex((song) => song.hash === currentHash)
  const start = position >= 0 ? position : 0
  return songs.slice(start, start + Math.max(0, limit))
}
