import assert from 'node:assert/strict'
import test from 'node:test'
import { createMarkdownRenderer } from 'vitepress'
import article from '../config/article.mjs'

test('each H1 opens its slide and ordinary horizontal rules remain visible', async () => {
  const md = await createMarkdownRenderer(process.cwd())
  md.use(article)
  const source = [
    '# Sample', '', '---', '', '<!-- @slide layout: center -->', '', '***', '',
    '| a | b |', '| --- | --- |', '| 1 | 2 |', '', '~~~md', '---', '~~~',
  ].join('\n')
  const ordinary = md.render(source, {})
  assert.equal(ordinary.match(/<hr/g).length, 2)
  assert.match(ordinary, /<DeckControls :slide="1" :total="2" \/><\/h1>/)
  const multi = md.render([
    '# First', '', '## Part', '', 'Body', '', '---', '', 'More', '',
    '~~~md', '# Example', '---', '~~~', '', '---', '', '# Second', '', '## End',
  ].join('\n'), {})
  assert.deepEqual(multi.match(/<DeckControls[^>]*>/g), [
    '<DeckControls :slide="1" :total="5" />',
    '<DeckControls :slide="4" :total="5" />',
  ])
  const doc = '---\ndeck: /decks/sample/\n---\n' + source
  const html = md.render(doc, {})
  assert.equal(html.match(/<hr/g).length, 1)
  assert.match(html, /DeckControls/)
  assert.match(html, /<table\b/)
  assert.match(html, /---/)
  assert.doesNotMatch(html, /@slide/)
  assert.doesNotMatch(md.render(doc, { searchIndex: true }), /DeckControls/)
  assert.throws(() => md.render(doc.replace('/decks/sample/', '../'), {}), /Invalid deck/)
})
