<template>
  <button class="print-button" @click="handlePrint" title="Print to PDF">
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
    >
      <path
        d="M6 9V2h12v7M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"
      />
      <path d="M6 14h12v8H6z" />
    </svg>
  </button>
</template>

<script setup>
const handlePrint = () => {
  try {
    // Try to print just this frame if as iframe
    window.focus() // Focus this frame
    window.print()
  } catch (e) {
    console.error('Print failed:', e)
  }
}
</script>

<style scoped>
.print-button {
  display: inline-flex;
  align-items: center;
  padding: 0 0.5em;
  border: 0;
  background: transparent;
  color: var(--vp-c-text-2);
  transition: color 0.5s;
  cursor: pointer;
}

.print-button:hover {
  color: var(--vp-c-text-1);
}

/* Mobile adjustments */
@media (max-width: 768px) {
  .print-button {
    margin: 1em 0; /* Center horizontally */
  }
}
</style>
