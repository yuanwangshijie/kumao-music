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

export function mergeShuffleFuture(order, currentHash, incoming, rng = Math.random) {
  const currentPosition = order.indexOf(currentHash)
  if (currentPosition < 0) return Array.from(new Set([...order, ...incoming]))
  const prefix = order.slice(0, currentPosition + 1)
  const seen = new Set(prefix)
  const future = []
  for (const hash of [...order.slice(currentPosition + 1), ...incoming]) {
    if (!hash || seen.has(hash)) continue
    seen.add(hash)
    future.push(hash)
  }
  return [...prefix, ...shuffleArray(future, rng)]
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
