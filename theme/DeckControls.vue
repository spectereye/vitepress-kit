<script setup>
defineProps({ slide: Number, total: Number })
</script>

<template>
  <span class="no-print heading-controls">
    <PrintButton />
    <PresentButton :slide="slide" :total="total" />
  </span>
</template>

<style scoped>
.heading-controls { display: inline-flex; align-items: center; vertical-align: middle; font-size: 20px; }
</style>
