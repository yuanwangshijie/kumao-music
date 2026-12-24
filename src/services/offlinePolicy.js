export function canCacheSong({ hasToken, hash, cached, caching }) {
  return Boolean(hasToken && hash && !cached && !caching)
}

export function isCacheRequestStale({ generation, currentGeneration, hash, invalidatedHashes }) {
  return generation !== currentGeneration || invalidatedHashes.has(hash)
}

export function selectEvictions({ items, totalSize, needed, maxBytes, keepHash }) {
  const evicted = []
  let remaining = totalSize
  for (let i = items.length - 1; i >= 0 && remaining + needed > maxBytes; i -= 1) {
    const item = items[i]
    if (item.hash === keepHash) continue
    evicted.push(item.hash)
    remaining -= item.size || 0
  }
  return { evicted, remainingTotal: remaining }
}
