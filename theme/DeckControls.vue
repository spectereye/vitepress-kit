<script setup>
import { computed, onMounted, ref } from 'vue'
import { useData } from 'vitepress'

const props = defineProps({ slide: Number, total: Number })
const { frontmatter, page } = useData()
const token = ref(null)
onMounted(() => { token.value = new URLSearchParams(location.search).get('token') })

const href = computed(() => {
  const { deck } = frontmatter.value
  if (deck && !import.meta.env.DEV) return deck + '#/' + props.slide
  const query = new URLSearchParams({
    page: '/' + page.value.relativePath.replace(/\.md$/, '.html'),
    slides: props.total,
  })
  if (page.value.relativePath.startsWith('private/') && token.value) query.set('token', token.value)
  return '/_present/index.html?' + query + '#/' + props.slide
})
</script>

<template>
  <span class="no-print heading-controls">
    <PrintButton />
    <a class="present-button" :href="href" target="_blank" rel="noopener noreferrer"
       title="Present in a new tab" aria-label="Present in a new tab">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
           stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M2 3h20M4 3v13h16V3M12 16v3m-4 3 4-3 4 3" />
        <path d="m10 7 4 2.5-4 2.5z" fill="currentColor" />
      </svg>
    </a>
  </span>
</template>

<style scoped>
.heading-controls { display: inline-flex; align-items: center; vertical-align: middle; font-size: 20px; }
.vp-doc a.present-button { display: inline-flex; padding: 0 .5em; color: var(--vp-c-text-2); }
.vp-doc a.present-button:hover { color: var(--vp-c-text-1); }
</style>
