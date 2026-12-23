<script setup>
import { QUALITIES, setAutoCache, setQuality, settings } from '../api'
import { showToast } from '../toast'

const open = defineModel('open', { type: Boolean, default: false })
defineProps({
  showAutoCache: { type: Boolean, default: false },
})

function chooseQuality(item) {
  setQuality(item.value)
  showToast(`已切换为${item.label}音质`)
  open.value = false
}

function toggleAutoCache(event) {
  setAutoCache(event.target.checked)
  showToast(settings.autoCache ? '已开启播放时自动缓存' : '已关闭播放时自动缓存')
}
</script>

<template>
  <transition name="sheet" :duration="240">
    <div v-if="open" class="quality-mask" @click.self="open = false">
      <div class="quality-sheet">
        <div class="sheet-head">
          <span>音质设置</span>
          <button @click="open = false">关闭</button>
        </div>
        <button
          v-for="item in QUALITIES"
          :key="item.value"
          class="quality-option"
          :class="{ active: settings.quality === item.value }"
          @click="chooseQuality(item)"
        >
          <span class="quality-name">{{ item.label }}</span>
          <span class="quality-desc">{{ item.desc }}</span>
          <span v-if="settings.quality === item.value" class="quality-check">✓</span>
        </button>
        <p class="quality-tip">切换后下一首生效；高品和无损需要账号权益，失败时会提示</p>
        <label v-if="showAutoCache" class="auto-cache-row">
          <span>
            <span class="quality-name">播放时自动缓存</span>
            <span class="quality-desc">默认关闭，开启后会后台下载当前歌曲占用本地存储</span>
          </span>
          <input type="checkbox" :checked="settings.autoCache" @change="toggleAutoCache" />
        </label>
      </div>
    </div>
  </transition>
</template>

<style scoped>
.sheet-enter-active .quality-sheet,
.sheet-leave-active .quality-sheet {
  transition: transform 0.22s cubic-bezier(0.32, 0.72, 0, 1);
}

.sheet-enter-from .quality-sheet,
.sheet-leave-to .quality-sheet {
  transform: translateY(100%);
}

.quality-mask {
  position: fixed;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  background: rgba(0, 0, 0, 0.55);
}

.quality-sheet {
  position: relative;
  width: 100%;
  max-width: 520px;
  padding: 0 16px calc(16px + var(--safe-bottom));
  border: 1px solid var(--glass-border);
  border-bottom: 0;
  border-radius: 28px 28px 0 0;
  background: var(--glass-bg);
  -webkit-backdrop-filter: var(--glass-blur);
  backdrop-filter: var(--glass-blur);
  box-shadow: var(--glass-shadow);
}

.quality-sheet::before {
  content: '';
  position: absolute;
  top: 6px;
  left: 50%;
  translate: -50% 0;
  width: 36px;
  height: 4px;
  border-radius: 999px;
  background: var(--glass-border);
}

.sheet-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 22px 0 16px;
  font-size: 15px;
  font-weight: 600;
  border-bottom: 1px solid var(--line);
}

.sheet-head button {
  color: var(--text-3);
  font-size: 13px;
  font-weight: 400;
}

.quality-option {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 14px 0;
  text-align: left;
  border-bottom: 1px solid var(--line);
  color: var(--text-2);
}

.quality-option.active {
  color: var(--accent-text);
}

.quality-name {
  font-size: 14px;
}

.quality-desc {
  flex: 1;
  color: var(--text-3);
  font-size: 11px;
}

.quality-check {
  font-size: 14px;
}

.quality-tip {
  margin: 14px 0 0;
  color: var(--text-3);
  font-size: 11px;
  line-height: 1.5;
}

.auto-cache-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 12px;
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--card);
}

.auto-cache-row > span {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.auto-cache-row input {
  width: 20px;
  height: 20px;
  flex: none;
  accent-color: var(--primary);
}
@supports not (translate: 0 0) {
  .quality-sheet::before {
    transform: translateX(-50%);
  }
}
</style>
