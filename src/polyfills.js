// 旧版车机/WebView 缺少 AbortController 时的最小兼容实现
if (typeof window !== 'undefined' && typeof window.AbortController === 'undefined') {
  class AbortSignalPolyfill {
    constructor() {
      this.aborted = false
      this._listeners = []
    }
    addEventListener(type, fn) {
      if (type === 'abort') this._listeners.push(fn)
    }
    removeEventListener(type, fn) {
      if (type !== 'abort') return
      this._listeners = this._listeners.filter((item) => item !== fn)
    }
  }
  class AbortControllerPolyfill {
    constructor() {
      this.signal = new AbortSignalPolyfill()
    }
    abort() {
      if (this.signal.aborted) return
      this.signal.aborted = true
      const listeners = this.signal._listeners.slice()
      this.signal._listeners = []
      for (const fn of listeners) {
        try {
          fn()
        } catch {
          // 忽略监听器异常
        }
      }
    }
  }
  AbortControllerPolyfill.__kumaoPolyfill = true
  window.AbortController = AbortControllerPolyfill
  window.AbortSignal = AbortSignalPolyfill
}

// 旧 Chromium 会识别 gap 属性但不支持 Flex Gap，用真实布局结果判断
if (typeof document !== 'undefined') {
  const flex = document.createElement('div')
  const first = document.createElement('span')
  const second = document.createElement('span')
  flex.style.cssText = 'position:absolute;visibility:hidden;display:flex;gap:4px'
  first.style.cssText = 'width:1px;flex:none'
  second.style.cssText = 'width:1px;flex:none'
  flex.appendChild(first)
  flex.appendChild(second)
  document.documentElement.appendChild(flex)
  const supported = flex.getBoundingClientRect().width >= 6
  flex.parentNode.removeChild(flex)
  if (!supported) document.documentElement.classList.add('no-flex-gap')

  const supportsBackdrop =
    typeof CSS !== 'undefined' &&
    typeof CSS.supports === 'function' &&
    (CSS.supports('backdrop-filter', 'blur(1px)') ||
      CSS.supports('-webkit-backdrop-filter', 'blur(1px)'))
  if (!supportsBackdrop) document.documentElement.classList.add('no-backdrop-filter')
}
