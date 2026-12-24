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

export function shouldHoldBackgroundPlayback({ hidden, wantPlaying, ended }) {
  return Boolean(hidden && wantPlaying && !ended)
}
