<script>
// Restore each path once per page session; remounts must keep current store values.
const restoredPaths = new Set()
</script>

<script setup>
import { computed, inject, ref, watch, nextTick, onMounted, Teleport, onUnmounted, watchEffect } from 'vue'
import { allStore } from '@site-store'
import { CALC_STORE_KEY } from './defineCalc.mjs'
import { debounce } from 'lodash-es'

const pageStore = inject(CALC_STORE_KEY, null)
const props = defineProps({
  v: {
    type: String,
    required: true,
    validator: value => typeof value === 'string' && value.length > 0,
  },
  store: {
    type: Object,
    default: null,
  },
})

// Prefer explicit store prop, then page-local defineCalc() store, then site-wide allStore.
const activeStore = computed(() => props.store ?? pageStore ?? allStore)
const isLocalStore = computed(() => Boolean(props.store || pageStore))
const storageKey = computed(() => {
  if (!isLocalStore.value) return props.v
  const pathname = typeof location !== 'undefined' ? location.pathname : ''
  return `vpk:${pathname}:${props.v}`
})

// Refs
const input = ref(null)
const measure = ref(null)

// Computed properties
const parsedPath = computed(() => parsePath(props.v))
const currentValue = computed(() => getValueFromPath(activeStore.value, parsedPath.value))
const fieldOwner = computed(() => parsedPath.value.length > 1 ? getValueFromPath(activeStore.value, parsedPath.value.slice(0, -1)) : activeStore.value)
const fieldName = computed(() => parsedPath.value[parsedPath.value.length - 1])
const numericRule = computed(() => (fieldOwner.value?.param_rules ?? fieldOwner.value?.input_rules)?.[fieldName.value])
const fieldError = computed(() => (fieldOwner.value?.param_errors ?? fieldOwner.value?.input_errors)?.[fieldName.value] || '')
const draftText = ref(undefined)
const displayValue = computed(() => draftText.value ?? currentValue.value)
watch(currentValue, () => { draftText.value = undefined }, { flush: 'sync' })
const measureText = computed(() => {
  // Measure the editing text as well as committed values.
  const value = displayValue.value
  return value?.toString() || ''
})
const optionsPath = computed(() => {
  const path = parsedPath.value.slice()
  path[path.length - 1] += '_options'
  return path
})
const options = computed(() => {
  const opts = getValueFromPath(activeStore.value, optionsPath.value)
  return Array.isArray(opts) ? opts : []
})

// Input configuration, input type
const inputConfig = computed(() => {
  const value = currentValue.value
  const opts = options.value

  // Handle boolean values with true/false options
  if (typeof value === 'boolean') {
    return {
      type: 'select',
      options: [true, false],
    }
  }

  if (Array.isArray(opts) && opts.length > 0) {
    if (Array.isArray(value)) {
      return { type: 'multi-select', options: opts }
    }
    return { type: 'select', options: opts }
  }

  return { type: 'text' }
})

////////// Input ///////////////////////////////////////////////////////////////

const inputWidth = ref('auto')

watchEffect(async () => {
  if (inputConfig.value.type !== 'text') return
  await nextTick()
  if (typeof document !== 'undefined') {
    await document.fonts.ready // now fonts loaded, then measure span.offsetWidth, important!
  }
  // otherwise input length and bottom border flicker on continuous refresh
  if (measure.value) {
    const baseWidth = measure.value.offsetWidth
    const padding = 0
    inputWidth.value = `${baseWidth + padding}px`
  }
})

////////// Select //////////////////////////////////////////////////////////////

const selectWidth = ref('auto') // New computed property for select width
const isSelectOpen = ref(false) // Watch for select state changes
const isSelectType = computed(() => ['select', 'multi-select'].includes(inputConfig.value.type))
const dropdownPosition = ref(null)
const dropdownContainer = ref(null)

// Unified measurement function
async function calculateTextWidth(text) {
  if (!measure.value || !text) return 'auto'
  await nextTick()
  await document.fonts.ready
  try {
    measure.value.textContent = text
    const baseWidth = measure.value.offsetWidth
    const padding = 0
    return `${Math.max(baseWidth + padding, 20)}px` // Ensure minimum width of selection
  } catch (e) {
    console.error('Error calculating text width:', e)
    return 'auto'
  }
}

// Computed properties using unified measurement
const currentValueWidth = ref('auto')
watchEffect(async () => {
  if (!isSelectType.value) return
  const currentText = currentValue.value?.toString() || ''
  currentValueWidth.value = await calculateTextWidth(currentText)
})

// Memoize the longest option calculation
const longestOption = computed(() => {
  if (!isSelectType.value) return ''
  return inputConfig.value.options.reduce((longest, option) => {
    const text = option?.toString() || ''
    return text.length > longest.length ? text : longest
  }, '')
})

const longestOptionWidth = ref('auto')
watchEffect(async () => {
  if (!isSelectType.value) return
  longestOptionWidth.value = await calculateTextWidth(longestOption.value)
})

watch(isSelectOpen, open => {
  return // act as comment below which caused unnecessary width change
  if (open) {
    selectWidth.value = longestOptionWidth.value
  } else {
    selectWidth.value = currentValueWidth.value
  }
})

// Watch for value changes to update width
watchEffect(() => {
  if (!isSelectOpen.value && isSelectType.value) {
    selectWidth.value = currentValueWidth.value
  }
})

////////// Update Filed ////////////////////////////////////////////////////////

/**
 * Parses array access notation into slice parameters
 * @param {string} arrayAccess - The array access string (e.g., "[0]", "[0:4]", "[0:4:2]")
 * @returns {{ start: number, end?: number, step?: number } | null}
 */
function parseArrayAccess(arrayAccess) {
  try {
    const match = arrayAccess.match(/\[(\d+)(?::(\d+))?(?::(\d+))?\]/)
    if (!match) return null

    const [, start, end, step] = match.map(n => (n ? parseInt(n) : undefined))

    if (isNaN(start)) return null

    // Single index case
    if (end === undefined) {
      return { start }
    }

    // Slice case
    return {
      start,
      end: isNaN(end) ? undefined : end,
      step: isNaN(step) ? 1 : step,
    }
  } catch (e) {
    console.error('Error parsing array access:', e)
    return null
  }
}

/**
 * Parses a path string into an array of path segments
 * @param {string} path - The path string (e.g., "pa[0].mtrl" or "pa[0:4].PHE_type")
 * @returns {Array<string | number | { type: 'slice', start: number, end: number, step: number }>}
 */
function parsePath(path) {
  if (!path) {
    console.error('Invalid path: path is empty')
    return []
  }

  try {
    const parts = path.match(/[^\[\].]+|\[\d+(?::\d+)*\]/g)
    if (!parts) return []

    return parts
      .map(part => {
        if (part.startsWith('[')) {
          const sliceParams = parseArrayAccess(part)
          if (!sliceParams) return null

          return sliceParams.end === undefined ? sliceParams.start : { type: 'slice', ...sliceParams }
        }
        return part
      })
      .filter(part => part !== null)
  } catch (e) {
    console.error('Error parsing path:', path, e)
    return []
  }
}

/**
 * Gets array elements based on slice parameters
 * @param {Array} array - The source array
 * @param {{ start: number, end: number, step: number }} slice - Slice parameters
 * @returns {Array}
 */
function getArraySlice(array, slice) {
  const result = []
  for (let i = slice.start; i < slice.end; i += slice.step) {
    if (i < array.length) {
      result.push(array[i])
    }
  }
  return result
}

/**
 * Gets a value from an object using a parsed path
 * @param {Object} obj - The source object
 * @param {Array} path - The parsed path array
 * @returns {any}
 */
function getValueFromPath(obj, path) {
  if (!Array.isArray(path) || path.length === 0) {
    console.error('Invalid path array:', path)
    return ''
  }

  try {
    let current = obj
    for (const part of path) {
      if (current === undefined || current === null) {
        console.error('Cannot access property of undefined/null:', part)
        return ''
      }

      if (part?.type === 'slice') {
        // For reading, we only need the first value in the slice
        current = current[part.start]
      } else {
        current = current[part]
      }
    }
    return current
  } catch (e) {
    console.error('Error accessing path:', path, e)
    return ''
  }
}

/**
 * Updates a value in the store and optionally saves to localStorage
 * @param {any} newValue - The new value to set
 * @param {boolean} save - Whether to save the value to localStorage
 */
function updateValue(newValue, save = true) {
  const fieldPath = parsePath(props.v)
  let target = activeStore.value

  const lastPart = fieldPath[fieldPath.length - 1]
  const parentPath = fieldPath.slice(0, -1)

  // Traverse to parent
  let targets = [target]
  for (const part of parentPath) {
    targets = targets.flatMap(current => {
      if (current === undefined || current === null) return []
      if (part?.type === 'slice') {
        return getArraySlice(current, part)
      }
      return [current[part]]
    })
  }

  // Apply updates
  targets.forEach(target => {
    if (target) {
      if (typeof target.set_input === 'function') {
        target.set_input(lastPart, newValue)
      } else {
        target[lastPart] = newValue
      }
    }
  })

  if (save && typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(storageKey.value, JSON.stringify(newValue))
    } catch (e) {
      console.error(`Error saving value for "${props.v}" to localStorage`, e)
    }
  }
}

/**
 * Updates a value in the store based on the input event
 * @param {Event} e - The input event
 */
function updateField(e) {
  // Prepare the new value based on input type
  let newValue
  switch (inputConfig.value.type) {
    case 'select':
      newValue = e.target.value === 'true' ? true : e.target.value === 'false' ? false : e.target.value
      break
    case 'multi-select':
      newValue = Array.from(e.target.selectedOptions).map(opt => (isNaN(opt.value) ? opt.value : Number(opt.value)))
      break
    default:
      if (numericRule.value) {
        newValue = e.target.value
        break
      }
      // Preserve decimal point by checking if the input ends with '.'
      newValue = e.target.value.endsWith('.')
        ? e.target.value
        : !isNaN(e.target.value) && e.target.value !== ''
        ? Number(e.target.value)
        : e.target.value
  }

  updateValue(newValue)
  if (numericRule.value) draftText.value = e.target.value
}

////////// Event Handler ///////////////////////////////////////////////////////

// Create debounced version of updateField for text inputs only
const handleDebouncedInput = debounce(e => {
  if (inputConfig.value.type === 'text') {
    updateField(e)
  }
}, 200)

/** Validate numeric edits immediately so invalid text cannot leave a stale acceptance result. */
function handleInputInput(e) {
  if (numericRule.value) updateField(e)
  else handleDebouncedInput(e)
}

// Add these new functions
function handleMultiSelectBlur(e) {
  if (!isClickingDropdown.value) {
    setTimeout(() => {
      isSelectOpen.value = false
    }, 100)
  }
}

function handleMultiSelectChange(e) {
  const value = e.target.value
  let newValues = [...(currentValue.value || [])]

  if (e.target.checked) {
    newValues.push(value)
  } else {
    newValues = newValues.filter(v => v !== value)
  }

  // Create a mock event object for the updateField function
  updateField({
    target: {
      selectedOptions: newValues.map(value => ({ value })),
    },
  })
}

// Update position calculation function
function positionDropdown(event) {
  const button = event.target
  const rect = button.getBoundingClientRect()
  dropdownPosition.value = {
    top: rect.bottom,
    left: rect.left,
    width: Math.max(rect.width, 150),
  }
  isSelectOpen.value = !isSelectOpen.value
}

// Update blur handler to use a ref to track if clicking inside dropdown
const isClickingDropdown = ref(false)

function handleDropdownMouseDown() {
  isClickingDropdown.value = true
}

function handleDropdownMouseUp() {
  isClickingDropdown.value = false
}

// Add new method to handle click outside
function handleClickOutside(event) {
  if (isSelectOpen.value) {
    // Check if click is outside both the button and dropdown
    const button = event.target.closest('.multi-select-button')
    const dropdown = event.target.closest('.multi-select-dropdown-wrapper')

    if (!button && !dropdown) {
      isSelectOpen.value = false
    }
  }
}

// Add event listener on mounted and remove on unmounted
onMounted(() => {
  document.addEventListener('click', handleClickOutside)

  if (typeof localStorage !== 'undefined' && !restoredPaths.has(storageKey.value)) {
    restoredPaths.add(storageKey.value)
    const storedValue = localStorage.getItem(storageKey.value)
    if (storedValue !== null) {
      try {
        const parsedValue = JSON.parse(storedValue)
        updateValue(parsedValue, false) // don't save back to storage
      } catch (e) {
        console.error(`Error loading value for "${props.v}" from localStorage`, e)
        localStorage.removeItem(storageKey.value) // remove corrupted data
      }
    }
  }
})

onUnmounted(() => {
  document.removeEventListener('click', handleClickOutside)
})
</script>

<template>
  <span class="input-container" :class="{ 'input-invalid': fieldError }">
    <!-- Select Input -->
    <select
      v-if="inputConfig.type === 'select'"
      :value="currentValue"
      @change="updateField"
      @focus="isSelectOpen = true"
      @blur="isSelectOpen = false"
      class="select-input"
      :style="{ width: selectWidth }"
      :aria-label="props.v"
      :aria-invalid="!!fieldError"
      :title="fieldError || undefined"
    >
      <option v-for="(option, index) in inputConfig.options" :key="index" :value="option">
        {{ option }}
      </option>
    </select>

    <!-- Multi-select Input -->
    <div
      v-else-if="inputConfig.type === 'multi-select'"
      class="custom-multi-select"
      role="listbox"
      :aria-label="props.v"
    >
      <button
        @click="positionDropdown"
        @blur="handleMultiSelectBlur"
        class="multi-select-button"
        :style="{ width: selectWidth }"
      >
        {{ currentValue?.join(', ') || 'Select options' }}
      </button>
      <Teleport to="#app">
        <div
          v-if="isSelectOpen"
          ref="dropdownContainer"
          class="multi-select-dropdown-wrapper"
          :style="{
            position: 'fixed',
            top: dropdownPosition?.top + 'px',
            left: dropdownPosition?.left + 'px',
            minWidth: dropdownPosition?.width + 'px',
          }"
        >
          <div class="multi-select-dropdown" @mousedown="handleDropdownMouseDown" @mouseup="handleDropdownMouseUp">
            <div class="multi-select-options-container">
              <label v-for="(option, index) in inputConfig.options" :key="index" class="multi-select-option">
                <input
                  type="checkbox"
                  :value="option"
                  :checked="currentValue?.includes(option)"
                  @change="handleMultiSelectChange"
                />
                {{ option }}
              </label>
            </div>
          </div>
        </div>
      </Teleport>
    </div>

    <!-- Text Input -->
    <template v-else>
      <input
        type="text"
        :value="displayValue"
        :style="{ width: inputWidth }"
        @input="handleInputInput"
        @blur="draftText = undefined"
        class="text-input"
        ref="input"
        :aria-label="props.v"
        :aria-invalid="!!fieldError"
        :title="fieldError || undefined"
      />
    </template>

    <!-- Unified measurement span -->
    <span ref="measure" class="measure-span">{{ measureText }}</span>
  </span>
</template>

<style scoped>
.input-invalid .text-input,
.input-invalid .select-input {
  outline: 1px solid #b42318;
  color: #b42318;
}


/* Using global styles to ensure they take precedence */
.multi-select-dropdown-wrapper {
  position: fixed;
  z-index: 9999;
}

.multi-select-dropdown {
  background-color: var(--vp-c-bg-alt, #ffffff) !important;
  color: var(--vp-c-text-1);
  border: 1px solid var(--vp-c-divider);
  border-radius: 4px;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
  max-height: 200px;
  overflow-y: auto;
  min-width: 150px;
  padding: 4px 0;
}

.multi-select-options-container {
  position: relative;
  z-index: 1;
}

.multi-select-option {
  display: block;
  padding: 8px;
  cursor: pointer;
  background-color: var(--vp-c-bg-alt, #ffffff) !important;
  border-bottom: 1px solid var(--vp-c-divider-light);
  white-space: nowrap;
}

.multi-select-option:hover {
  background-color: var(--vp-c-bg-soft) !important;
}

.input-container {
  position: relative;
  display: inline-block;
  isolation: isolate;
  z-index: 1;
}

.text-input {
  background: transparent;
  border: none;
  outline: none;
  box-sizing: content-box;
  font-size: inherit;
  font-family: inherit;
  color: inherit;
  box-shadow: inset 0 -1px 0 0 var(--vp-c-brand-1);
  position: relative;
  z-index: 1;
}

.select-input,
.multi-select-input {
  width: auto;
  background: transparent;
  border: none;
  border-bottom: 1px solid var(--vp-c-brand-1);
  border-radius: 0;
  padding: 0;
  font-size: inherit;
  font-family: inherit;
  color: inherit;
  cursor: pointer;
  appearance: none;
  box-shadow: none;
}

.select-input:focus,
.multi-select-input:focus {
  outline: none;
  border-bottom: 1px solid var(--vp-c-brand-1);
  box-shadow: inset 0 -1px 0 0 var(--vp-c-brand-1);
}

.measure-span {
  position: absolute;
  visibility: hidden;
  white-space: pre;
  font-size: inherit;
  font-family: inherit;
  padding: 0 4px;
  margin: 0;
  border: 0;
  height: 0;
  overflow: hidden;
}

.custom-multi-select {
  position: relative;
  display: inline-block;
}

.multi-select-button {
  background: transparent;
  border: none;
  border-bottom: 1px solid var(--vp-c-brand-1);
  padding: 0;
  font-size: inherit;
  font-family: inherit;
  color: inherit;
  cursor: pointer;
  text-align: left;
}

.multi-select-button:focus {
  outline: none;
  box-shadow: inset 0 -1px 0 0 var(--vp-c-brand-1);
}

@media print {
  .text-input {
    box-shadow: none;
  }

  .select-input,
  .multi-select-input,
  .multi-select-button {
    border: none;
  }
}
</style>
