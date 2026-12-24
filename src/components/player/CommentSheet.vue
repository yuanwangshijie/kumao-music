<script setup>
import { onUnmounted, ref, watch } from 'vue'
import { api, auth } from '../../api'
import { player } from '../../play'
import { showToast } from '../../toast'
import { fixImg } from '../../utils'
import '../../styles/sheets.css'

const open = defineModel('open', { type: Boolean, default: false })
const commentText = ref('')
const commentSending = ref(false)
const comments = ref([])
const commentPage = ref(1)
const commentLoading = ref(false)
const commentTotal = ref(0)
const repliesMap = ref({})
let commentSeq = 0
let commentAbort = null

function abortComments() {
  if (commentAbort) {
    commentAbort.abort()
    commentAbort = null
  }
}

async function startComments() {
  abortComments()
  comments.value = []
  commentPage.value = 1
  commentTotal.value = 0
  repliesMap.value = {}
  commentText.value = ''
  commentSeq += 1
  commentLoading.value = false
  await loadComments()
}

async function loadComments(more = false) {
  if (commentLoading.value) return
  const song = player.current
  if (!song) return
  abortComments()
  const controller = new AbortController()
  commentAbort = controller
  const targetHash = song.hash
  const targetPage = more ? commentPage.value + 1 : 1
  const seq = ++commentSeq
  commentLoading.value = true
  try {
    const result = await api.musicComments(song, targetPage, 20, { signal: controller.signal })
    if (seq !== commentSeq || player.current?.hash !== targetHash) return
    commentPage.value = targetPage
    comments.value = targetPage > 1 ? [...comments.value, ...result.comments] : result.comments
    commentTotal.value = result.total
  } catch (error) {
    if (seq === commentSeq && !error.aborted) showToast(error.message)
  } finally {
    if (commentAbort === controller) commentAbort = null
    if (seq === commentSeq) commentLoading.value = false
  }
}

async function toggleReplies(comment) {
  const state = repliesMap.value[comment.id]
  if (state?.loaded) {
    repliesMap.value = { ...repliesMap.value, [comment.id]: { ...state, open: !state.open } }
    return
  }
  const targetHash = player.current?.hash
  const song = player.current
  if (!song) return
  repliesMap.value = {
    ...repliesMap.value,
    [comment.id]: { loading: true, loaded: false, open: true, list: [] },
  }
  try {
    const result = await api.commentReplies(song, comment.id)
    if (player.current?.hash !== targetHash) return
    repliesMap.value = {
      ...repliesMap.value,
      [comment.id]: { loading: false, loaded: true, open: true, list: result.replies },
    }
  } catch (error) {
    showToast(error.message)
    repliesMap.value = {
      ...repliesMap.value,
      [comment.id]: { loading: false, loaded: false, open: false, list: [] },
    }
  }
}

async function submitComment() {
  const content = commentText.value.trim()
  const song = player.current
  if (!content || commentSending.value || !song) return
  const targetHash = song.hash
  if (!auth.token || !auth.userid) {
    showToast('请先登录')
    return
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    showToast('离线状态无法评论')
    return
  }
  commentSending.value = true
  try {
    await api.sendComment(song, content)
    if (player.current?.hash !== targetHash) {
      showToast('评论已发送')
      return
    }
    commentText.value = ''
    showToast('评论已发送')
    comments.value = []
    commentPage.value = 1
    await loadComments()
  } catch (error) {
    showToast(error.message)
  } finally {
    commentSending.value = false
  }
}

watch(open, (value) => {
  if (value) startComments()
  else abortComments()
})

watch(
  () => player.current?.hash,
  (hash) => {
    if (open.value && hash) startComments()
  }
)

onUnmounted(abortComments)
</script>

<template>
  <transition name="sheet" :duration="240">
        <div v-if="open" class="comment-mask" @click.self="open = false">
        <div class="comment-sheet">
          <div class="sheet-head">
            <span>评论{{ commentTotal ? ` ${commentTotal}` : '' }}</span>
            <button @click="open = false">关闭</button>
          </div>
          <div class="sheet-body">
            <div v-if="commentLoading && !comments.length" class="loading">加载中…</div>
            <div v-else-if="!comments.length" class="empty">暂无评论</div>
            <div v-for="item in comments" :key="item.id" class="comment-item">
              <img v-if="item.pic" class="comment-avatar" :src="fixImg(item.pic, 60)" alt="" />
              <div v-else class="comment-avatar comment-avatar-fallback">♪</div>
              <div class="comment-main">
                <div class="comment-meta">{{ item.user }} · {{ item.time }}</div>
                <div class="comment-text">{{ item.content }}</div>
                <div class="comment-foot">
                  <span class="comment-like">
                    <svg viewBox="0 0 24 24" fill="currentColor">
                      <path d="M12 20.3 4.6 13a4.7 4.7 0 0 1 6.6-6.7l.8.8.8-.8A4.7 4.7 0 1 1 19.4 13z" />
                    </svg>
                    {{ item.likes }}
                  </span>
                  <button v-if="item.replyCount" class="reply-toggle" @click="toggleReplies(item)">
                    {{ repliesMap[item.id]?.open ? '收起回复' : `展开 ${item.replyCount} 条回复` }}
                  </button>
                </div>
                <div v-if="repliesMap[item.id]?.open" class="reply-list">
                  <div v-if="repliesMap[item.id].loading" class="reply-loading">加载中…</div>
                  <div
                    v-for="(reply, i) in repliesMap[item.id].list"
                    :key="reply.id || i"
                    class="reply-item"
                  >
                    <span class="reply-user">{{ reply.user }}：</span>{{ reply.content }}
                    <span class="reply-like">♥ {{ reply.likes }}</span>
                  </div>
                </div>
              </div>
            </div>
            <button
              v-if="comments.length && comments.length < commentTotal"
              class="load-more"
              :disabled="commentLoading"
              @click="loadComments(true)"
            >
              {{ commentLoading ? '加载中…' : '加载更多' }}
            </button>
          </div>

          <div class="comment-input-row">
            <input
              v-model="commentText"
              type="text"
              maxlength="200"
              placeholder="写评论…"
              @keyup.enter="submitComment"
            />
            <button :disabled="commentSending || !commentText.trim()" @click="submitComment">
              {{ commentSending ? '发送中…' : '发送' }}
            </button>
          </div>
        </div>
      </div>
      </transition>
</template>
