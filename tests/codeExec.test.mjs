import assert from 'node:assert/strict'
import test from 'node:test'
import MarkdownIt from 'markdown-it'
import { createMarkdownRenderer } from 'vitepress'
import article from '../config/article.mjs'
import { slideStarts } from '../config/boundaries.mjs'
import codeExec from '../config/codeExec.mjs'

let cachedMd
async function createRenderer() {
  if (!cachedMd) {
    cachedMd = await createMarkdownRenderer(process.cwd())
    cachedMd.use(codeExec)
    cachedMd.use(article)
  }
  return cachedMd
}

test('merges multiple exec/calc blocks, hoists and deduplicates imports, and adds smart auto-imports', async () => {
  const md = await createRenderer()
  const source = [
    '# Beam',
    '',
    '```js exec',
    'import {',
    '  foo,',
    '  bar,',
    "} from './helpers.js'",
    'const $ = defineCalc({',
    '  F: 1000,',
    '  L: 2000,',
    '  get M() { return round((this.F * this.L) / 4, 2) },',
    '})',
    '```',
    '',
    '## Section',
    '',
    '```js calc',
    "import { foo, bar } from './helpers.js'",
    'const extra = computed(() => $.M * 2)',
    '```',
    '',
    'Moment = {{ $.M }}',
  ].join('\n')

  const env = {}
  const html = md.render(source, env)
  assert.doesNotMatch(html, /const \$ = defineCalc/)
  assert.ok(env.sfcBlocks?.scriptSetup, 'expected a hoisted <script setup> block')
  const script = env.sfcBlocks.scriptSetup.content
  assert.equal((script.match(/from '\.\/helpers\.js'/g) || []).length, 1)
  assert.match(script, /import \{ computed \} from 'vue'/)
  assert.match(script, /import \{ defineCalc \} from 'vitepress-kit\/common\/defineCalc\.mjs'/)
  assert.match(script, /import \{ round \} from 'mathjs'/)
  assert.doesNotMatch(script, /\bwatch\b/)
  assert.doesNotMatch(script, /\bevaluate\b/)
  assert.match(script, /const extra = computed/)
  assert.match(html, /Moment = \{\{ \$\.M \}\}/)
})

test('supports show, fold, ts exec, and skips shadowed/imported auto-import names', async () => {
  const md = await createRenderer()
  const source = [
    '# Calc',
    '',
    '```ts exec show',
    "import { round as customRound } from 'mathjs'",
    'const round = (x: number) => Math.round(x)',
    'const value: number = customRound(1.234, 2) + round(1.8)',
    '```',
    '',
    '```js exec fold',
    'const label = "defineCalc should not trigger auto-import inside string"',
    '```',
  ].join('\n')

  const env = {}
  const html = md.render(source, env)
  const script = env.sfcBlocks.scriptSetup.content
  assert.match(env.sfcBlocks.scriptSetup.tagOpen, /lang="ts"/)
  assert.match(html, /language-ts/)
  assert.match(html, /<ContentToggle show-text="Code" hide-text="Code">/)
  assert.match(html, /language-js/)
  assert.doesNotMatch(script, /defineCalc\.mjs/)
  assert.doesNotMatch(script, /import \{ round \} from 'mathjs'/)
})

test('merges with existing <script setup>, handles CRLF, and strips scripts for searchIndex', async () => {
  const md = await createRenderer()
  const source = [
    '# Merged',
    '',
    '<script setup>',
    'const a = ref(1)',
    '</script>',
    '',
    '```js exec',
    'const b = computed(() => a.value + 1)',
    '```',
  ].join('\r\n')

  const env = {}
  md.render(source, env)
  const script = env.sfcBlocks.scriptSetup.content
  assert.match(script, /import \{ ref, computed \} from 'vue'/)
  assert.match(script, /const a = ref\(1\)/)
  assert.match(script, /const b = computed\(\(\) => a\.value \+ 1\)/)

  const searchEnv = { searchIndex: true }
  const searchHtml = md.render(source, searchEnv)
  assert.doesNotMatch(searchEnv.sfcBlocks.scriptSetup?.content ?? '', /const b = computed/)
  assert.doesNotMatch(searchHtml, /const b = computed/)
})

test('hidden exec fences do not create blank slides in slideStarts', () => {
  const md = new MarkdownIt({ html: true })
  const tokens = md.parse([
    '```js exec',
    'const $ = defineCalc({ x: 1 })',
    '```',
    '',
    '---',
    '',
    '# Slide 1',
    '',
    '---',
    '',
    '```js calc',
    'const y = 2',
    '```',
    '',
    '---',
    '',
    '## Slide 2',
  ].join('\n'), {})

  assert.equal(slideStarts(tokens).length, 2)
})
