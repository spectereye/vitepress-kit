<template>
  <nav class="dynamic-toc" aria-label="Table of Contents">
    <ul>
      <li
        v-for="heading in headings"
        :key="heading.id"
        :class="[`level-${heading.level}`, { 'has-anchor': heading.hasAnchor }]"
      >
        <a 
          :href="`#${heading.id}`" 
          @click="scrollToHeading"
          :aria-label="`Jump to section: ${heading.text}`"
        >
          {{ heading.text }}
        </a>
      </li>
    </ul>
  </nav>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, computed } from 'vue'

// Props with validation
const props = defineProps({
  depth: {
    type: Number,
    default: 2,
    validator: value => value >= 1 && value <= 6,
  },
  skipH1: {
    type: Boolean,
    default: true,
  },
})

const headings = ref([])

// Computed properties
const headingSelector = computed(() => {
  const startLevel = props.skipH1 ? 2 : 1
  const levels = Array.from(
    { length: props.depth - startLevel + 1 }, 
    (_, i) => `h${i + startLevel}[id]`
  )
  return levels.join(', ')
})

// Utility functions
const cleanHeadingText = text => {
  return text
    .replace(/​/g, '')
    .replace(/\s*#\s*$/, '')
    .trim()
}

const isHeadingVisible = element => {
  const toggleContent = element.closest('.toggle-content')
  if (!toggleContent) return true
  
  return !toggleContent.classList.contains('is-hidden') && 
         !toggleContent.classList.contains('no-print')
}

// Core functionality
const updateHeadings = () => {
  try {
    const headingElements = document.querySelectorAll(headingSelector.value)
    
    headings.value = Array.from(headingElements)
      .filter(isHeadingVisible)
      .filter(el => el.id)
      .map(el => ({
        id: el.id,
        text: cleanHeadingText(el.textContent),
        level: parseInt(el.tagName[1]),
        hasAnchor: el.querySelector('.header-anchor') !== null,
      }))
      .filter(heading => heading.text)
  } catch (error) {
    console.warn('Error updating TOC:', error)
  }
}

const scrollToHeading = event => {
  event.preventDefault()
  const id = event.target.getAttribute('href').slice(1)
  const element = document.getElementById(id)
  if (element) {
    element.scrollIntoView({ behavior: 'smooth' })
    window.history.pushState(null, '', `#${id}`)
  }
}

// Lifecycle hooks
onMounted(() => {
  const retry = (attempts = 3) => {
    setTimeout(() => {
      updateHeadings()
      if (headings.value.length === 0 && attempts > 0) {
        retry(attempts - 1)
      }
    }, 200 * (4 - attempts))
  }
  retry()

  const observer = new MutationObserver(mutations => {
    const relevantChanges = ['childList', 'attributes']
    const relevantAttributes = ['id', 'style', 'class']
    
    const shouldUpdate = mutations.some(mutation => 
      relevantChanges.includes(mutation.type) && 
      (!mutation.attributeName || relevantAttributes.includes(mutation.attributeName))
    )
    
    if (shouldUpdate) {
      updateHeadings()
    }
  })

  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['id', 'style', 'class'],
  })

  onBeforeUnmount(() => {
    observer.disconnect()
  })
})
</script>

<style>
/* ... existing styles ... */
</style>
