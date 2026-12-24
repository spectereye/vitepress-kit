<template>
  <div class="toggle-wrapper" style="isolation: isolate">
    <label class="toggle-label no-print" @click="toggleVisibility">
      <div class="triangle-icon" :class="{ 'is-open': isVisible }" role="button" :aria-expanded="isVisible"></div>
      <span class="toggle-label-text">
        {{ isVisible ? hideText : showText }}
      </span>
    </label>

    <div
      ref="contentRef"
      class="toggle-content"
      :class="{ 'is-hidden': !isVisible, 'no-print': !isVisible }"
      role="region"
      :aria-hidden="!isVisible"
    >
      <slot></slot>
    </div>
  </div>
</template>

<script setup>
import { ref, nextTick } from 'vue'
import { onMounted } from 'vue'

// Props with TypeScript-style definitions for better IDE support
const props = defineProps({
  showText: {
    type: String,
    default: 'Details',
  },
  hideText: {
    type: String,
    default: 'Details',
  },
  initShow: {
    type: Boolean,
    default: false,
  },
})

const isVisible = ref(props.initShow)
const contentRef = ref(null)

// Utility functions
const normalizeText = text => {
  return text
    .replace(/[\s\u00A0\u200B-\u200D\uFEFF]+/g, '')
    .replace(/[​]/g, '')
    .trim()
}

// Core functionality
const updateOutline = () => {
  setTimeout(() => {
    // Target both desktop and mobile outline containers
    const outlineContainers = document.querySelectorAll('.VPDocAsideOutline, .VPLocalNavOutlineDropdown')
    if (!outlineContainers.length) return

    outlineContainers.forEach(outlineContainer => {
      const links = outlineContainer.querySelectorAll('.outline-link')
      const headers = contentRef.value?.querySelectorAll('h2, h3, h4, h5, h6') || []
      const headerTexts = new Set([...headers].map(header => normalizeText(header.textContent)))

      links.forEach(link => {
        const linkText = normalizeText(link.textContent)
        const listItem = link.closest('.outline-link')
        if (listItem && headerTexts.has(linkText)) {
          listItem.classList.toggle('hidden-outline-item', !isVisible.value)
        }
      })
    })
  }, 100) // Small delay to ensure outline is rendered
}

const toggleVisibility = async () => {
  isVisible.value = !isVisible.value
  await nextTick()
  updateOutline()
}

// Lifecycle hooks
onMounted(() => {
  // Always update outline on mount, regardless of initShow value
  updateOutline()

  // Add click listener for the "On this page" button
  const observer = new MutationObserver(mutations => {
    mutations.forEach(mutation => {
      if (mutation.addedNodes.length > 0) {
        updateOutline()
      }
    })
  })

  // Observe changes to the body element to detect when the outline popup is added
  observer.observe(document.body, {
    childList: true,
    subtree: true,
  })
})
</script>

<style>
.toggle-wrapper {
  margin: 1rem 0;
}

.toggle-label {
  display: flex;
  align-items: center;
  cursor: pointer;
  user-select: none;
  margin-bottom: 0.5rem;
}

.triangle-icon {
  width: 0;
  height: 0;
  border-left: 6px solid transparent;
  border-right: 6px solid transparent;
  border-top: 6px solid currentColor;
  transform: rotate(-90deg);
  transition: transform 0.2s;
  margin-right: 0.5rem;
}

.triangle-icon.is-open {
  transform: rotate(0);
}

.toggle-label-text {
  color: var(--vp-c-brand);
  transition: color 0.2s;
}

.toggle-label:hover .toggle-label-text {
  color: var(--vp-c-brand-dark);
}

.toggle-content {
  transition: height 0.2s ease-out, opacity 0.2s ease-out;
  overflow: hidden;
}

.toggle-content.is-hidden {
  height: 0 !important;
  opacity: 0;
  overflow: hidden;
  margin: 0 !important;
  padding: 0 !important;
}

.hidden-outline-item {
  display: none !important;
  visibility: hidden !important;
  opacity: 0 !important;
  height: 0 !important;
  overflow: hidden !important;
  margin: 0 !important;
  padding: 0 !important;
}

@media print {
  .no-print {
    display: none !important;
  }

  .toggle-content:not(.no-print) {
    height: auto !important;
    opacity: 1 !important;
    overflow: visible !important;
  }
}
</style>
