import assert from 'node:assert/strict'
import test from 'node:test'
import { createMarkdownRenderer } from 'vitepress'
import markdownItKatex from 'markdown-it-katex'
import markdownTableSpans from '../config/markdownTableSpans.mjs'

const md = await createMarkdownRenderer(process.cwd())
const ordinaryTable = '| A | B |\n| --- | --- |\n| | |\n| \\^ | \\> |\n| `^` | `>` |\n| x^2 | a > b |'
const ordinaryHtml = md.render(ordinaryTable)
md.use(markdownItKatex)
md.use(markdownTableSpans)

function bodyCells(source) {
  return md.render(source).match(/<tbody>[\s\S]*?<\/tbody>/)?.[0].match(/<td\b[^>]*>[\s\S]*?<\/td>/g) ?? []
}

test('ordinary tables, blank cells, and escaped markers stay unchanged', () => {
  assert.equal(md.render(ordinaryTable), ordinaryHtml)
})

test('consecutive upward markers extend one cell', () => {
  assert.deepEqual(bodyCells('| A | B |\n| --- | --- |\n| image | 1 |\n| ^ | 2 |\n| ^ | 3 |'), [
    '<td rowspan="3">image</td>', '<td>1</td>', '<td>2</td>', '<td>3</td>',
  ])
})

test('rightward markers support multiple columns and header cells', () => {
  const source = '| > | > | Title |\n| --- | --- | --- |\n| > | > | value |'
  assert.match(md.render(source), /<th colspan="3">Title<\/th>/)
  assert.deepEqual(bodyCells(source), ['<td colspan="3">value</td>'])
})

test('combined spans accept repeated carets or a horizontally merged caret', () => {
  const source = '| A | B | C |\n| --- | --- | --- |\n| > | value | 1 |\n| ^ | ^ | 2 |\n| > | ^ | 3 |'
  assert.deepEqual(bodyCells(source), [
    '<td colspan="2" rowspan="3">value</td>', '<td>1</td>', '<td>2</td>', '<td>3</td>',
  ])
})

test('incomplete rectangles and dangling markers remain visible', () => {
  const source = '| A | B |\n| --- | --- |\n| ^ | > |\n| > | value |\n| ^ | keep |'
  assert.deepEqual(bodyCells(source), [
    '<td>^</td>', '<td>&gt;</td>', '<td colspan="2">value</td>', '<td>^</td>', '<td>keep</td>',
  ])
})

test('rowspans do not cross table or header boundaries', () => {
  const source = '| A | B |\n| --- | --- |\n| ^ | first |\n\n| C | D |\n| --- | --- |\n| ^ | second |'
  assert.doesNotMatch(md.render(source), /rowspan/)
})

test('destination alignment survives horizontal merging', () => {
  assert.deepEqual(bodyCells('| A | B |\n| --- | ---: |\n| > | value |'), [
    '<td style="text-align:right" colspan="2">value</td>',
  ])
})
