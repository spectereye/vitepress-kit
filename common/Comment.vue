<script>
let turnstilePromise

/** Share the Turnstile script across page navigation, allowing retries on failure. */
function loadTurnstile() {
  if (window.turnstile) return Promise.resolve(window.turnstile)
  if (!turnstilePromise) {
    turnstilePromise = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      const timer = setTimeout(fail, 15000)
      /** Allow a subsequent attempt if the script cannot be loaded. */
      function fail() {
        clearTimeout(timer)
        script.remove()
        turnstilePromise = undefined
        reject(new Error('Verification could not load. Please try again.'))
      }
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
      script.async = true
      script.onload = () => {
        clearTimeout(timer)
        if (window.turnstile) resolve(window.turnstile)
        else fail()
      }
      script.onerror = fail
      document.head.appendChild(script)
    })
  }
  return turnstilePromise
}
</script>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useData, useRoute } from 'vitepress'
import { orderComments } from './commentThreads.mjs'

const { theme } = useData()
const route = useRoute()
const siteKey = computed(() => theme.value.comments?.turnstileSiteKey || '')
const comments = ref([])
const orderedComments = computed(() => orderComments(comments.value))
const name = ref('')
const body = ref('')
const reply = ref(null)
const token = ref('')
const error = ref('')
const verificationError = ref('')
const notice = ref('')
const loading = ref(false)
const submitting = ref(false)
const hasMore = ref(false)
const challenge = ref(null)
const textarea = ref(null)
let widgetId
let page = ''
let cursor = 0
let generation = 0
let stopWatching

/** Read JSON responses, including a helpful error when Functions are unavailable. */
async function requestComments(url, options = {}) {
  const headers = new Headers(options.headers)
  const accessToken = new URLSearchParams(window.location.search).get('token')
  if (accessToken) headers.set('X-Page-Token', accessToken)
  const response = await fetch(url, { ...options, headers, signal: AbortSignal.timeout(15000) })
  if (!response.headers.get('Content-Type')?.includes('application/json')) {
    throw new Error('Comments require the Cloudflare Pages deployment or a local Pages server.')
  }
  const data = await response.json()
  if (!response.ok) throw new Error(data.error || 'Comments are unavailable.')
  return data
}

/** Fetch the next batch without losing comments posted during pagination. */
async function loadComments() {
  if (loading.value) return
  const current = generation
  loading.value = true
  error.value = ''
  try {
    const data = await requestComments(`/api/comments?page=${encodeURIComponent(page)}&after=${cursor}`)
    if (current !== generation) return
    const merged = new Map(comments.value.map(comment => [comment.id, comment]))
    for (const comment of data.comments) merged.set(comment.id, comment)
    comments.value = [...merged.values()]
    cursor = data.comments.at(-1)?.id ?? cursor
    hasMore.value = data.hasMore
  } catch (reason) {
    if (current === generation) error.value = reason.message
  } finally {
    if (current === generation) loading.value = false
  }
}

/** Render verification only on pages that contain this component. */
async function setupChallenge() {
  const current = generation
  verificationError.value = ''
  token.value = ''
  if (!siteKey.value) return
  try {
    const turnstile = await loadTurnstile()
    if (current !== generation) return
    if (widgetId !== undefined) turnstile.remove(widgetId)
    widgetId = turnstile.render(challenge.value, {
      sitekey: siteKey.value,
      action: 'comment',
      theme: 'auto',
      callback: value => { token.value = value; verificationError.value = '' },
      'expired-callback': () => { token.value = '' },
      'error-callback': () => {
        token.value = ''
        verificationError.value = 'Verification failed. Please try again.'
      },
    })
  } catch (reason) {
    if (current === generation) verificationError.value = reason.message
  }
}

/** Start a new page discussion and invalidate in-flight work from the previous page. */
function resetPage() {
  generation++
  page = window.location.pathname
  cursor = 0
  comments.value = []
  body.value = ''
  reply.value = null
  token.value = ''
  notice.value = ''
  error.value = ''
  hasMore.value = false
  loading.value = false
  submitting.value = false
  if (widgetId !== undefined) window.turnstile?.remove(widgetId)
  widgetId = undefined
  loadComments()
  setupChallenge()
}

/** Focus the shared form while preserving the visitor's draft. */
async function startReply(comment) {
  reply.value = comment
  await nextTick()
  textarea.value?.focus()
}

/** Publish immediately and display the returned comment without a page reload. */
async function submitComment() {
  if (submitting.value || !token.value) return
  const current = generation
  const parent = reply.value
  submitting.value = true
  error.value = ''
  notice.value = ''
  try {
    const data = await requestComments('/api/comments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ page, name: name.value, body: body.value,
        parentId: parent?.id ?? null, token: token.value }),
    })
    if (current !== generation) return
    if (!comments.value.some(comment => comment.id === data.comment.id)) {
      comments.value.push({ ...data.comment, parent_name: parent?.name ?? null })
    }
    body.value = ''
    reply.value = null
    notice.value = 'Your comment has been posted.'
  } catch (reason) {
    if (current === generation) error.value = reason.message
  } finally {
    if (current === generation) {
      submitting.value = false
      token.value = ''
      if (widgetId !== undefined) window.turnstile?.reset(widgetId)
    }
  }
}

onMounted(() => {
  stopWatching = watch([() => route.path, siteKey], resetPage, { immediate: true, flush: 'post' })
})
onBeforeUnmount(() => {
  generation++
  stopWatching?.()
  if (widgetId !== undefined) window.turnstile?.remove(widgetId)
})
</script>

<template>
  <section class="page-comments no-print" aria-label="Comments">
    <h2>Comments</h2>
    <p>Leave a comment or reply. No account needed; names are not verified.</p>
    <p v-if="!siteKey">Comments are not configured yet.</p>
    <form v-else @submit.prevent="submitComment">
      <p v-if="reply">
        Replying to {{ reply.name }}
        <button type="button" :disabled="submitting" @click="reply = null">Cancel reply</button>
      </p>
      <label>Your name
        <input v-model="name" required maxlength="80" autocomplete="nickname" :disabled="submitting" />
      </label>
      <label>{{ reply ? 'Your reply' : 'Your comment' }}
        <textarea ref="textarea" v-model="body" required maxlength="4000" rows="3" :disabled="submitting"></textarea>
      </label>
      <div ref="challenge"></div>
      <p v-if="verificationError" role="status">
        {{ verificationError }} <button type="button" @click="setupChallenge">Retry verification</button>
      </p>
      <button class="submit-comment" type="submit" :disabled="submitting || !token || !name.trim() || !body.trim()">
        {{ submitting ? 'Posting…' : reply ? 'Post reply' : 'Post comment' }}
      </button>
    </form>
    <p v-if="notice" role="status">{{ notice }}</p>
    <p v-if="error" role="alert">{{ error }} <button type="button" @click="loadComments">Reload comments</button></p>
    <p v-if="loading" role="status">Loading comments…</p>
    <p v-else-if="!comments.length && !error">No comments yet.</p>
    <ol class="comment-list">
      <li v-for="comment in orderedComments" :key="comment.id" :class="{ reply: comment.parent_id }">
        <strong>{{ comment.name }}</strong>
        <time :datetime="comment.created_at">{{ new Date(comment.created_at).toLocaleString() }}</time>
        <p class="comment-body">{{ comment.body }}</p>
        <button v-if="siteKey" type="button" :disabled="submitting" @click="startReply(comment)">Reply</button>
      </li>
    </ol>
    <button v-if="hasMore" type="button" :disabled="loading" @click="loadComments">Load more comments</button>
  </section>
</template>

<style scoped>
.page-comments {
  margin-top: 1rem; padding: 0.75rem 1rem; border-radius: 6px;
  background: var(--vp-c-bg-soft); font-size: 0.8em; line-height: 1.5;
}
.page-comments h2 { margin: 0; padding-top: 0; border-top: 0; font-size: 1.5em; line-height: 1.4; }
.page-comments p { margin: 0.5rem 0; line-height: 1.5; }
.page-comments > :last-child { margin-bottom: 0; }
form, label { display: grid; }
form { gap: 0.5rem; margin-bottom: 0.75rem; }
label { gap: 0.25rem; }
.page-comments form p { margin: 0; }
input, textarea {
  width: 100%; padding: 0.4rem 0.5rem; border: 1px solid var(--vp-c-divider);
  border-radius: 6px; background: var(--vp-c-bg); color: var(--vp-c-text-1); font: inherit;
}
textarea { resize: vertical; }
button { color: var(--vp-c-brand-1); text-decoration: underline; }
button:disabled { opacity: 0.5; cursor: not-allowed; }
.submit-comment { justify-self: start; padding: 0.35rem 0.75rem; border: 1px solid currentColor; border-radius: 6px; text-decoration: none; }
.comment-list { margin: 0.5rem 0 0; padding: 0; list-style: none; }
.comment-list:empty { display: none; }
.comment-list li { margin-top: 0; padding: 0.5rem 0; border-top: 1px solid var(--vp-c-divider); }
.comment-list li.reply { margin-left: 1rem; padding-left: 1rem; border-left: 2px solid var(--vp-c-divider); }
time { display: block; color: var(--vp-c-text-2); font-size: 0.85em; }
.comment-body { white-space: pre-wrap; overflow-wrap: anywhere; }
@media print { .page-comments { display: none; } }
</style>
