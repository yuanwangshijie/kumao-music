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
