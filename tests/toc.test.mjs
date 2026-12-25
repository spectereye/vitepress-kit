import assert from 'node:assert/strict'
import test from 'node:test'
import { createMarkdownRenderer } from 'vitepress'
import { createSharedConfig } from '../config/index.mjs'

test('supports both [TOC] and [[TOC]] markers and ignores mismatched brackets', async () => {
  const cfg = createSharedConfig({ sidebar: false })
  const md = await createMarkdownRenderer(process.cwd(), cfg.markdown)

  const single = md.render(['# Title', '', '[TOC]', '', '## Section A', '', '## Section B'].join('\n'), {})
  assert.match(single, /class="table-of-contents"/)
  assert.match(single, /href="#section-a"/)
  assert.match(single, /href="#section-b"/)

  const doubled = md.render(['# Title', '', '[[TOC]]', '', '## Section A'].join('\n'), {})
  assert.match(doubled, /class="table-of-contents"/)
  assert.match(doubled, /href="#section-a"/)

  const mismatched = md.render(['# Title', '', '[TOC]]', '', '## Section A'].join('\n'), {})
  assert.doesNotMatch(mismatched, /class="table-of-contents"/)
})
