import { slides } from '#slidev/slides'
// Slidev 53.5.2's drawing dropdown uses floating-vue without importing its positioning stylesheet.
import 'floating-vue/dist/style.css'

/** Give Slidev a route for each section in the current VitePress document. */
export default function setup() {
  const count = Number(new URLSearchParams(location.search).get('slides'))
  if (!Number.isInteger(count) || count < 1 || count > 1000) throw new Error('Invalid slide count')
  const [template] = slides.value
  slides.value = Array.from({ length: count }, (_, index) => ({
    ...template, no: index + 1, meta: { ...template.meta },
  }))
}
