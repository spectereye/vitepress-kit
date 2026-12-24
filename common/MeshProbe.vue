<script setup>
import { ref } from 'vue'

const fine = ref(false)
</script>

<template>
  <figure class="mesh-probe">
    <svg viewBox="0 0 432 96" role="img" aria-label="Illustrative rectangular mesh">
      <rect width="432" height="96" fill="#e5f4f3" />
      <g stroke="#11746e" stroke-width="1">
        <path v-for="i in (fine ? 36 : 18)" :key="'x'+i" :d="'M'+i*(fine ? 12 : 24)+' 0v96'" />
        <path v-for="i in (fine ? 8 : 4)" :key="'y'+i" :d="'M0 '+i*(fine ? 12 : 24)+'h432'" />
      </g>
    </svg>
    <figcaption>
      <button type="button" :aria-pressed="fine" @click.stop="fine = !fine">
        {{ fine ? 'Coarsen mesh' : 'Refine mesh' }}
      </button>
      <output>{{ fine ? '2 mm · 1.99 mm' : '4 mm · 1.98 mm' }}</output>
    </figcaption>
  </figure>
</template>

<style scoped>
.mesh-probe { max-width: 28rem; margin: 1.2em 0; }
svg { display: block; width: 100%; }
figcaption { display: flex; align-items: center; justify-content: space-between; margin-top: .75em; }
button { background: #08665f; color: white; border-radius: .4em; padding: .35em .9em; }
@media print { button { display: none; } }
</style>
