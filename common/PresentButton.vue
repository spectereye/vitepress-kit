<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useData } from 'vitepress'

const props = defineProps({
  slide: { type: Number, default: 1 },
  total: { type: Number, default: 0 },
})

const { frontmatter, page } = useData()
const token = ref(null)
const detectedTotal = ref(0)
let observer = null

function syncSlideCount() {
  if (props.total > 0 || typeof document === 'undefined') return
  const count = document.querySelectorAll('.vp-doc .article-slide[data-slide]').length
  if (count !== detectedTotal.value) {
    detectedTotal.value = count
  }
}

onMounted(() => {
  token.value = new URLSearchParams(location.search).get('token')
  if (props.total > 0) return
  syncSlideCount()
  const target =
    document.getElementById('VPContent') ||
    document.getElementById('app') ||
    document.body
  if (target) {
    observer = new MutationObserver(syncSlideCount)
    observer.observe(target, { childList: true, subtree: true })
  }
})

watch(
  () => page.value.relativePath,
  () => nextTick(syncSlideCount)
)

onBeforeUnmount(() => {
  if (observer) {
    observer.disconnect()
    observer = null
  }
})

const effectiveTotal = computed(() =>
  props.total > 0 ? props.total : detectedTotal.value
)

const showButton = computed(() => {
  if (props.total > 0) return true
  if (page.value.isNotFound) return false
  return Boolean(frontmatter.value.deck) || (frontmatter.value.layout !== 'home' && effectiveTotal.value > 0)
})

const href = computed(() => {
  const { deck } = frontmatter.value
  if (deck && !import.meta.env.DEV) return deck + '#/' + props.slide
  const query = new URLSearchParams({
    page: '/' + (page.value.relativePath || '').replace(/\.md$/, '.html'),
    slides: String(Math.max(1, effectiveTotal.value)),
  })
  if (page.value.relativePath?.startsWith('private/') && token.value) {
    query.set('token', token.value)
  }
  return '/_present/index.html?' + query + '#/' + props.slide
})
</script>

<template>
  <a
    v-if="showButton"
    class="present-button"
    :href="href"
    target="_blank"
    rel="noopener noreferrer"
    title="Present in a new tab"
    aria-label="Present in a new tab"
  >
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M2 3h20M4 3v13h16V3M12 16v3m-4 3 4-3 4 3" />
      <path d="m10 7 4 2.5-4 2.5z" fill="currentColor" />
    </svg>
  </a>
</template>

<style scoped>
a.present-button {
  display: inline-flex;
  align-items: center;
  padding: 0 0.5em;
  color: var(--vp-c-text-2);
  transition: color 0.5s;
  text-decoration: none;
}

a.present-button:hover {
  color: var(--vp-c-text-1);
}

@media (max-width: 768px) {
  a.present-button {
    margin: 1em 0;
  }
}
</style>
