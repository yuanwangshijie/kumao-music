export function resolveResumeTime(songHash, ...requests) {
  const match = requests.find((item) => {
    const time = Number(item?.time)
    return item?.hash === songHash && Number.isFinite(time) && time > 0
  })
  return match ? Number(match.time) : 0
}

export function nextSequentialIndex(index, length) {
  if (!Number.isInteger(length) || length <= 0) return -1
  const current = Number.isFinite(index) ? Math.trunc(index) : -1
  return (current + 1) % length
}

export function shouldResumeTransientPause({ wantPlaying, guardUntil, now }) {
  return Boolean(wantPlaying && guardUntil > now)
}

export function mergeUniqueSongs(current, incoming) {
  const seen = new Set()
  const merged = []
  for (const song of [...current, ...incoming]) {
    if (!song?.hash || seen.has(song.hash)) continue
    seen.add(song.hash)
    merged.push(song)
  }
  return merged
}

export function shouldRefillQueue({ queueLength, index, mode, shuffleOrder, currentHash, threshold = 2 }) {
  if (!queueLength || mode === 'single') return false
  let remaining = queueLength - index - 1
  if (mode === 'shuffle') {
    const position = shuffleOrder.indexOf(currentHash)
    remaining = position >= 0 ? shuffleOrder.length - position - 1 : remaining
  }
  return remaining >= 0 && remaining <= threshold
}
