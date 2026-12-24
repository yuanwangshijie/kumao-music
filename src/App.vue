<script setup>
import { onMounted, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import TabBar from './components/TabBar.vue'
import { auth } from './api'
import { autoDaily } from './services/daily'
import { loadLikes } from './likes'
import { clearQueue } from './play'
import { showToast, toastState } from './toast'

const route = useRoute()
const shellRef = ref(null)

async function runDaily() {
  try {
    const result = await autoDaily()
    if (result.status === 'ok') showToast('今日签到和 1 天 VIP 已完成')
    else if (result.status === 'fail') showToast(`自动执行失败：${result.errors.join('；')}`)
  } catch (error) {
    console.error('[daily] autoDaily failed', error)
  }
}

onMounted(() => {
  runDaily()
  loadLikes()
})
watch(
  () => auth.token,
  (token, previousToken) => {
    if (token) {
      runDaily()
      loadLikes()
    } else {
      if (previousToken) clearQueue()
      loadLikes()
    }
  }
)
</script>

<template>
  <div ref="shellRef" class="shell">
    <router-view v-slot="{ Component }">
      <keep-alive :include="['Discover', 'Mine']">
        <component :is="Component" />
      </keep-alive>
    </router-view>
  </div>
  <div v-if="!route.meta.fullscreen" class="bottom-dock">
    <TabBar />
  </div>
  <transition name="toast">
    <div v-if="toastState.visible" class="toast">{{ toastState.msg }}</div>
  </transition>
</template>
