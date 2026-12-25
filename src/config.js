const env = import.meta.env || {}

function basePath(value, fallback) {
  return String(value || fallback).replace(/\/$/, '')
}

export const CONFIG = {
  apiBase: basePath(env.VITE_API_BASE, '/api'),
  mediaBase: basePath(env.VITE_MEDIA_BASE, '/media'),
  requestTimeout: 15000,
  lyricOffset: 0.2,
  scrubSecondsPerPx: 0.3,
  scrubThresholdPx: 8,
  scrubPreviewTimeout: 5000,
  offlineMaxBytes: 2 * 1024 * 1024 * 1024,
  offlineConcurrency: 2,
  historyLimit: 50,
  maxAutoSkip: 5,
  searchSuggestDelay: 250,
}

export function mediaProxyUrl(url, size) {
  const target = size ? String(url).replace('{size}', size) : url
  return `${CONFIG.mediaBase}/?url=${encodeURIComponent(target)}`
}
