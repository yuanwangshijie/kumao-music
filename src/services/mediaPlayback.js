export function playMedia(media, onError) {
  let result
  try {
    result = media.play()
  } catch (error) {
    onError?.(error)
    return
  }
  if (result && typeof result.catch === 'function') {
    result.catch((error) => onError?.(error))
  }
}
