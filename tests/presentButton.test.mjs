import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { createSharedConfig } from '../config/index.mjs'

test('createSharedConfig places PresentButton immediately after PrintButton in nav', () => {
  const config = createSharedConfig({ sidebar: false })
  const components = config.themeConfig.nav
    .filter(item => item.type === 'component')
    .map(item => item.component)
  const printIdx = components.indexOf('PrintButton')
  assert.ok(printIdx >= 0, 'expected PrintButton in themeConfig.nav')
  assert.equal(components[printIdx + 1], 'PresentButton')
})

test('theme registers PresentButton and DeckControls delegates to it', () => {
  const themeSource = readFileSync(new URL('../theme/index.js', import.meta.url), 'utf8')
  assert.match(themeSource, /import PresentButton from '\.\.\/common\/PresentButton\.vue'/)
  assert.match(themeSource, /app\.component\('PresentButton', PresentButton\)/)

  const deckControlsSource = readFileSync(new URL('../theme/DeckControls.vue', import.meta.url), 'utf8')
  assert.match(deckControlsSource, /<PresentButton\s+:slide="slide"\s+:total="total"\s*\/>/)
  assert.doesNotMatch(deckControlsSource, /class="present-button"/)
})
