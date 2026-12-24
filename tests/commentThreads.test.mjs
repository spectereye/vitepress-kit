import assert from 'node:assert/strict'
import test from 'node:test'
import { orderComments } from '../common/commentThreads.mjs'

test('replies to the first comment stay with it instead of appearing below the last comment', () => {
  const comments = [
    { id: 1, parent_id: null },
    { id: 2, parent_id: null },
    { id: 3, parent_id: 1 },
    { id: 4, parent_id: 2 },
    { id: 5, parent_id: 3 },
    { id: 6, parent_id: 1 },
  ]
  assert.deepEqual(orderComments(comments).map(comment => comment.id), [1, 3, 5, 6, 2, 4])
  assert.deepEqual(comments.map(comment => comment.id), [1, 2, 3, 4, 5, 6])
})

test('pagination keeps replies visible until their parents are loaded', () => {
  const reply = { id: 53, parent_id: 51 }
  const first = { id: 1, parent_id: null }
  assert.deepEqual(orderComments([reply, first]), [first, reply])
  const parent = { id: 51, parent_id: null }
  const last = { id: 52, parent_id: null }
  assert.deepEqual(orderComments([reply, first, last, parent]), [first, parent, reply, last])
  assert.deepEqual(orderComments([]), [])
})
