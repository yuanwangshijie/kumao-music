;(function () {
  function showFallback() {
    var el = document.getElementById('boot-fallback')
    if (el) {
      el.hidden = false
      el.style.display = 'flex'
    }
  }
  function supported() {
    return (
      typeof window.Promise !== 'undefined' &&
      typeof window.fetch !== 'undefined' &&
      typeof window.Symbol !== 'undefined' &&
      typeof window.Proxy !== 'undefined'
    )
  }
  if (!supported()) showFallback()
  window.addEventListener(
    'error',
    function (event) {
      if (event && event.target && event.target.tagName === 'SCRIPT') showFallback()
    },
    true
  )
  setTimeout(function () {
    var app = document.getElementById('app')
    if (app && !app.children.length) showFallback()
  }, 12000)
})()
