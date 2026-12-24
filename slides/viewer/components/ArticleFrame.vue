<script>
import { ref } from 'vue'
const outline = ref([])
const pendingAnchor = ref(null)
let outlineScrollTop = 0
</script>

<script setup>
import { nextTick, ref, watch } from 'vue'
import { useDarkMode, useIsSlideActive, useNav, useSlideContext } from '@slidev/client'

const { $page, $renderContext } = useSlideContext()
const active = useIsSlideActive()
const { currentSlideNo, go, next, prev, nextSlide, prevSlide } = useNav()
const { isDark } = useDarkMode()
const outlineNav = ref(null)
const frameRef = ref(null)

const query = new URLSearchParams(location.search)
const source = new URL(query.get('page'), location.origin)
if (source.origin !== location.origin || source.search || source.hash ||
    !source.pathname.endsWith('.html') || source.pathname.startsWith('/_present/'))
  throw new Error('Invalid article path')
if (query.has('token') && source.pathname.startsWith('/private/')) source.searchParams.set('token', query.get('token'))
source.searchParams.set('slide', $page.value)

const normalizePath = p => p.replace(/(?:\/index)?\.html$/, '') || '/'

function headingText(el) {
  const clone = el.cloneNode(true)
  clone.querySelectorAll('.header-anchor, .heading-controls, .no-print, .katex-mathml').forEach(n => n.remove())
  return clone.textContent.replace(/\u200B/g, '').replace(/\s+/g, ' ').trim()
}

function readOutline(doc) {
  let lastTitle = ''
  let cont = 0
  return [...doc.querySelectorAll('.article-slide[data-slide]')].map(section => {
    const slide = Number(section.dataset.slide)
    const primary = section.querySelector('h1, h2')
    if (primary) {
      cont = 0
      lastTitle = headingText(primary) || `Slide ${slide}`
      return { slide, title: lastTitle, level: Number(primary.tagName[1]), continuation: false }
    }
    const sub = section.querySelector('h3, h4')
    if (sub) return { slide, title: headingText(sub) || `Slide ${slide}`, level: 3, continuation: true }
    if (lastTitle) {
      cont += 1
      return { slide, title: `${lastTitle} (cont.${cont > 1 ? ` ${cont}` : ''})`, level: 3, continuation: true }
    }
    return { slide, title: `Slide ${slide}`, level: 1, continuation: false }
  })
}

function findAnchor(doc, rawId) {
  let id = rawId
  try { id = decodeURIComponent(rawId) } catch {}
  return doc.getElementById(id) || doc.getElementById(rawId) || doc.querySelector(`[name="${CSS.escape(id)}"]`)
}

function scrollAnchor(doc, id, behavior = 'auto') {
  const anchor = findAnchor(doc, id)
  if (!anchor) return false
  if (anchor.closest('.article-slide[data-slide]')?.querySelector('h1, h2') === anchor)
    doc.defaultView?.scrollTo({ top: 0, behavior })
  else
    anchor.scrollIntoView({ behavior, block: 'start' })
  return true
}

const FORWARDED_KEYS = new Set(['o', '`', 'g', 'd', 'f', 'Escape'])

/** Apply Slidev's linear navigation and view shortcuts consistently across TOC and iframe focus. */
function handleNavKey(event, { allowSpace = true } = {}) {
  if (event.ctrlKey || event.altKey || event.metaKey) return
  if (event.target.closest?.('input,select,textarea,[contenteditable]')) return
  const actions = {
    ArrowRight: () => (event.shiftKey ? nextSlide() : next()),
    ArrowLeft: () => (event.shiftKey ? prevSlide() : prev()),
    ArrowDown: () => nextSlide(),
    ArrowUp: () => prevSlide(),
    PageDown: () => next(),
    PageUp: () => prev(),
  }
  const action = actions[event.key]
  if (action) {
    event.preventDefault()
    event.stopPropagation()
    action()
    return
  }
  if (allowSpace && event.key === ' ' && !event.target.closest?.('button,a,summary,[role="button"],label')) {
    event.preventDefault()
    event.stopPropagation()
    if (event.shiftKey) prev()
    else next()
    return
  }
  if (!event.shiftKey && !event.repeat && FORWARDED_KEYS.has(event.key)) {
    event.preventDefault()
    event.stopPropagation()
    if (['BUTTON', 'A'].includes(document.activeElement?.tagName)) document.activeElement.blur()
    // Dispatch paired keydown/keyup so Slidev's magicKeys never sticks true across iframe unmounts.
    document.dispatchEvent(new KeyboardEvent('keydown', { key: event.key, code: event.code, bubbles: true }))
    document.dispatchEvent(new KeyboardEvent('keyup', { key: event.key, code: event.code, bubbles: true }))
  }
}

function onOutlineKeydown(event) {
  if (event.target.closest?.('button,a')) handleNavKey(event, { allowSpace: false })
}

/** Dismiss open Slidev menus/popovers when clicking inside the article iframe. */
function dismissPopups(frame) {
  if (!document.querySelector('.z-menu, .v-popper__popper--shown')) return
  for (const type of ['pointerdown', 'mousedown', 'click'])
    frame.dispatchEvent(new MouseEvent(type, { bubbles: true }))
}

/** Route same-page hash links (including [[TOC]] and DynamicTOC) to their mapped slide. */
function handleHashClick(event) {
  // Do not check defaultPrevented: VitePress's window capture router calls preventDefault before document capture runs.
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const doc = event.currentTarget
  const link = event.target.closest?.('a[href]')
  if (!link || link.hasAttribute('download') || (link.target && link.target !== '_self')) return
  if (!link.hash || link.hash === '#' || link.origin !== doc.location.origin) return
  if (normalizePath(link.pathname) !== normalizePath(doc.location.pathname)) return
  const id = link.hash.slice(1)
  const targetSlide = Number(findAnchor(doc, id)?.closest('.article-slide[data-slide]')?.dataset.slide)
  if (!targetSlide) return
  event.preventDefault()
  event.stopImmediatePropagation()
  if (targetSlide === $page.value) scrollAnchor(doc, id, 'smooth')
  else {
    pendingAnchor.value = { slide: targetSlide, id }
    go(targetSlide)
  }
}

function syncDoc(doc) {
  if (!outline.value.length) outline.value = readOutline(doc)
  if (pendingAnchor.value?.slide === $page.value && scrollAnchor(doc, pendingAnchor.value.id))
    pendingAnchor.value = null
  return outline.value.length > 0 && pendingAnchor.value?.slide !== $page.value
}

/** Forward iframe pointer coordinates so Slidev's laser tracks across the full slide. */
function forwardMouse(frame, event) {
  const rect = frame.getBoundingClientRect()
  const scaleX = frame.clientWidth ? rect.width / frame.clientWidth : 1
  const scaleY = frame.clientHeight ? rect.height / frame.clientHeight : 1
  window.dispatchEvent(new MouseEvent('mousemove', {
    clientX: rect.left + event.clientX * scaleX,
    clientY: rect.top + event.clientY * scaleY,
  }))
  event.currentTarget.documentElement.style.cursor =
    document.body.classList.contains('slidev-self-laser-active') ? 'none' : ''
}

function onLoad(event) {
  const frame = event.target
  const doc = frame.contentDocument
  if (!doc) return
  doc.documentElement.classList.toggle('dark', isDark.value)
  doc.addEventListener('keydown', handleNavKey)
  doc.addEventListener('click', handleHashClick, true)
  doc.addEventListener('pointerdown', () => dismissPopups(frame), { passive: true })
  doc.addEventListener('mousemove', e => forwardMouse(frame, e), { passive: true })
  // Static builds are SSR; dev mode mounts #app asynchronously after iframe load.
  if (!syncDoc(doc) && doc.body) {
    const observer = new MutationObserver(() => {
      if (syncDoc(doc)) observer.disconnect()
    })
    observer.observe(doc.body, { childList: true, subtree: true })
  }
}

function selectSlide(slide, event) {
  pendingAnchor.value = null
  event.currentTarget.blur()
  go(slide)
}

watch(isDark, dark => {
  frameRef.value?.contentDocument?.documentElement.classList.toggle('dark', dark)
})

watch([active, currentSlideNo, outline], async ([isActive]) => {
  if (!isActive) return
  await nextTick()
  if (!outlineNav.value) return
  outlineNav.value.scrollTop = outlineScrollTop
  outlineNav.value.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' })
}, { immediate: true })
</script>

<template>
  <div class="viewer-shell">
    <aside class="viewer-outline" aria-label="Presentation outline">
      <nav ref="outlineNav" class="outline-scroll" @scroll="outlineScrollTop = $event.currentTarget.scrollTop"
           @keydown="onOutlineKeydown">
        <ol class="outline-list">
          <li v-for="item in outline" :key="item.slide" class="outline-item"
              :class="[`level-${item.level}`, { 'is-active': item.slide === currentSlideNo, 'is-cont': item.continuation }]">
            <button type="button" class="outline-btn" :title="item.title"
                    :aria-current="item.slide === currentSlideNo ? 'page' : undefined"
                    @click="selectSlide(item.slide, $event)">{{ item.title }}</button>
          </li>
        </ol>
      </nav>
    </aside>
    <div class="viewer-stage">
      <!-- Mount visible slides so calculators can measure their input widths. -->
      <iframe v-if="active || $renderContext !== 'slide'" ref="frameRef" :title="'Slide ' + $page" :src="source.href"
              class="viewer-frame" @load="onLoad" />
    </div>
  </div>
</template>

<style scoped>
.viewer-shell { position: absolute; inset: 0; display: grid; grid-template-columns: 10rem minmax(0, 1fr); background: var(--vp-c-bg); font-family: var(--vp-font-family-base); }
.viewer-outline { display: flex; flex-direction: column; min-width: 0; min-height: 0; padding-bottom: 3.5rem; background: var(--vp-c-bg-alt); color: var(--vp-c-text-2); border-left: 1px solid var(--vp-c-divider); border-right: 1px solid var(--vp-c-divider); }
.outline-scroll { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 0.9rem 0.6rem 0.75rem; }
.outline-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 0.2rem; }
.outline-btn { display: block; width: 100%; border: 0; background: transparent; color: inherit; text-align: left; padding: 0.38rem 0.5rem; border-radius: 0.375rem; font-size: 0.8rem; line-height: 1.35; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; cursor: pointer; }
.outline-btn:hover { color: var(--vp-c-text-1); background: var(--vp-c-default-soft); }
.level-1 .outline-btn { color: var(--vp-c-text-1); font-weight: 600; }
.level-2 .outline-btn { padding-left: 0.85rem; }
.level-3 .outline-btn, .is-cont .outline-btn { padding-left: 1.15rem; font-size: 0.75rem; opacity: 0.84; }
.is-active .outline-btn { background: var(--vp-c-brand-soft); color: var(--vp-c-brand-1); font-weight: 600; opacity: 1; }
.viewer-stage { position: relative; min-width: 0; min-height: 0; padding-bottom: 3.5rem; background: var(--vp-c-bg); }
.viewer-frame { display: block; width: 100%; height: 100%; border: 0; }
</style>
