export function evaluatePlaybackHealth({
  playing,
  loading,
  paused,
  ended,
  offline,
  currentTime,
  lastProgressAt,
  now,
  threshold,
}) {
  if (!playing || ended) return 'ok'
  if (loading) return 'wait'
  if (offline) return 'wait'
  if (paused) return 'resume'
  if (Number.isFinite(currentTime) && now - lastProgressAt >= threshold) return 'recover'
  return 'ok'
}
