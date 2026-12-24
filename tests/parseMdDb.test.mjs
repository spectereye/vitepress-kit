import assert from 'node:assert/strict'
import test from 'node:test'
import { parseMdDb } from '../common/parseMdDb.mjs'

const fixture = `## parts.v2

| category | name | size@width | size@height | offset | note |
| --- | --- | --- | --- | --- | --- |
| frame | Small | 1.5 | 2e2 | -3 | left\\|right |
| frame | Large | 10 | 20 | 0 | spare |
| bolt | M8 | 8 | 30 | .5 | steel |

## ignored

| unrelated | table |
`

test('reads arbitrary sections, grouping columns, and nested fields', () => {
  const parts = parseMdDb(fixture, 'parts.v2')
  assert.deepEqual(Object.keys(parts), ['frame', 'bolt'])
  assert.deepEqual(parts.frame[0], {
    name: 'Small', size: { width: 1.5, height: 200 }, offset: -3, note: 'left|right',
  })
  assert.equal(parts.frame.length, 2)
  assert.equal(parts.bolt[0].offset, 0.5)
})

test('handles CRLF and rejects invalid tables or missing sections', () => {
  assert.deepEqual(parseMdDb(fixture.replace(/\r?\n/g, '\r\n'), 'parts.v2'), parseMdDb(fixture, 'parts.v2'))
  assert.throws(() => parseMdDb(fixture, 'missing'), /missing section/)
  assert.throws(() => parseMdDb(fixture.replace('1.5', '1e999'), 'parts.v2'), /Markdown database:/)
})

test('treats special object keys as ordinary database keys', () => {
  const source = '## keys\n| group | __proto__@value | constructor |\n| --- | --- | --- |\n| __proto__ | 5 | text |'
  const data = parseMdDb(source, 'keys')
  assert.equal(Object.getPrototypeOf(data), Object.prototype)
  assert.equal(data.__proto__[0].__proto__.value, 5)
  assert.equal(data.__proto__[0].constructor, 'text')
})
