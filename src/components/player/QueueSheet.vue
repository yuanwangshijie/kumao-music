<script setup>
import { ref } from 'vue'
import { clearQueue, moveInQueue, playAt, player, removeFromQueue } from '../../play'
import '../../styles/sheets.css'

const open = defineModel('open', { type: Boolean, default: false })
const dragIndex = ref(-1)
let queueDrag = null

function queueItems() {
  return player.displayQueue
}

function shuffleMode() {
  return player.mode === 'shuffle'
}

function canDrag() {
  return !player.queueRefill && !shuffleMode()
}

function queueTitle() {
  return player.queueRefill ? '待播放' : '播放队列'
}

function queueIndex(item) {
  const index = player.queue.indexOf(item)
  return index >= 0 ? index : player.queue.findIndex((song) => song.hash === item.hash)
}

function playQueueItem(item) {
  const index = queueIndex(item)
  if (index < 0) return
  playAt(index)
  open.value = false
}

function deleteQueueItem(item) {
  const index = queueIndex(item)
  if (index >= 0) removeFromQueue(index)
}

function isCurrent(item) {
  return item.hash === player.current?.hash
}

function startQueueDrag(index, event) {
  const row = event.currentTarget.closest('.queue-item')
  event.preventDefault()
  queueDrag = { index, startY: event.touches[0].clientY, height: row?.offsetHeight || 44 }
  dragIndex.value = index
}

function endQueueDrag(event) {
  if (!queueDrag) return
  const delta = event.changedTouches[0].clientY - queueDrag.startY
  const offset = Math.round(delta / queueDrag.height)
  const from = queueDrag.index
  const to = Math.max(0, Math.min(player.queue.length - 1, from + offset))
  queueDrag = null
  dragIndex.value = -1
  if (to !== from) moveInQueue(from, to)
}

function cancelQueueDrag() {
  queueDrag = null
  dragIndex.value = -1
}

</script>

<template>
  <transition name="sheet" :duration="240">
        <div v-if="open" class="comment-mask" @click.self="open = false">
          <div class="comment-sheet">
            <div class="sheet-head">
              <span>{{ queueTitle() }} {{ queueItems().length }}{{ shuffleMode() ? ' · 随机顺序' : '' }}</span>
              <button @click="open = false">关闭</button>
            </div>
            <div class="sheet-body">
              <div
                v-for="(item, i) in queueItems()"
                :key="item.hash + i"
                class="queue-item"
                :class="{ active: isCurrent(item), dragging: dragIndex === i }"
                @click="playQueueItem(item)"
              >
                <span
                  v-if="canDrag()"
                  class="queue-drag"
                  aria-hidden="true"
                  @touchstart="startQueueDrag(i, $event)"
                  @touchend="endQueueDrag"
                  @touchcancel="cancelQueueDrag"
                >⋮⋮</span>
                <span class="queue-index">{{ isCurrent(item) && player.playing ? '♪' : i + 1 }}</span>
                <span class="queue-name">{{ item.name }}<small> · {{ item.singer }}</small></span>
                <button class="queue-del" aria-label="从队列移除" @click.stop="deleteQueueItem(item)">×</button>
              </div>
              <div v-if="!queueItems().length" class="empty">队列为空</div>
              <button v-if="player.queue.length" class="queue-clear" @click="clearQueue(); open = false">
                清空队列
              </button>
            </div>
          </div>
        </div>
      </transition>
</template>
