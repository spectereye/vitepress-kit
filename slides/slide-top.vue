<template>
  <nav class="chapters" aria-label="Chapters">
    <Toc />
  </nav>
</template>

<style>
.slidev-page:has(.chapters) .slidev-layout { padding-left: 16rem; }
.chapters {
  position: absolute;
  inset: 0 auto 0 0;
  width: 13rem;
  padding: 3rem 1rem 5rem;
  overflow: auto;
  background: #103332;
  color: #c7d9d7;
  font-size: 1rem;
}
.chapters ol { list-style: none; padding: 0; }
.chapters a { display: block; padding: .7rem; border-radius: .4rem; }
.chapters .slidev-toc-item-active > a { background: #97eee0; color: #103332; }
</style>
