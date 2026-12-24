import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

import { onRequest } from '../comments/api/comments.js'
import { onRequest as privateMiddleware } from '../comments/_middleware.js'

/** Run the real migration and SQL through a minimal D1-compatible binding. */
function setup(t) {
  const db = new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys = ON')
  db.exec(readFileSync(new URL('../comments/migrations/0001_comments.sql', import.meta.url), 'utf8'))
  t.after(() => db.close())
  const env = {
    PRIVATE_PAGE_TOKEN: 'test-access',
    TURNSTILE_SECRET_KEY: 'test-secret',
    COMMENTS_DB: {
      prepare(sql) {
        return {
          bind(...values) {
            const statement = db.prepare(sql)
            return {
              async all() { return { results: statement.all(...values) } },
              async first() { return statement.get(...values) ?? null },
            }
          },
        }
      },
    },
  }
  t.mock.method(globalThis, 'fetch', async () => Response.json({ success: true, hostname: 'site.test', action: 'comment' }))
  const post = (changes = {}, headers = {}, origin = 'https://site.test') => onRequest({ env, request: new Request(`${origin}/api/comments`, {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify({ page: '/article', name: 'Guest', body: 'Hello', token: 'test-token', ...changes }),
  }) })
  const get = (page = '/article', after = 0, headers = {}) => onRequest({ env,
    request: new Request(`https://site.test/api/comments?page=${encodeURIComponent(page)}&after=${after}`, { headers }) })
  return { db, env, post, get }
}

test('publishes immediately, isolates pages, and preserves replies and plain text', async t => {
  const { post, get } = setup(t)
  const response = await post({ body: '<script>alert(1)</script>' })
  assert.equal(response.status, 201)
  const { comment } = await response.json()
  assert.equal((await post({ parentId: comment.id, name: 'Reader', body: 'Reply' })).status, 201)
  const listing = await (await get()).json()
  assert.equal(listing.comments.length, 2)
  assert.equal(listing.comments[0].body, '<script>alert(1)</script>')
  assert.equal(listing.comments[1].parent_id, comment.id)
  assert.equal(listing.comments[1].parent_name, 'Guest')
  assert.deepEqual((await (await get('/another')).json()).comments, [])
  assert.equal((await post({ page: '/another', parentId: comment.id })).status, 400)
})

test('private comments require page access for reads, writes, and replies', async t => {
  const { post, get, db } = setup(t)
  const accessToken = 'test-access'
  const headers = { 'X-Page-Token': accessToken }
  for (const page of ['/private/secret', '/%70rivate/secret', '/private%2Fsecret', '/private']) {
    for (const deniedHeaders of [{}, { 'X-Page-Token': 'wrong' }]) {
      assert.equal((await get(page, 0, deniedHeaders)).status, 403)
      assert.equal((await post({ page }, deniedHeaders)).status, 403)
    }
    const response = await post({ page }, headers)
    assert.equal(response.status, 201)
    const { comment } = await response.json()
    assert.equal((await post({ page, parentId: comment.id }, headers)).status, 201)
    const listing = await get(page, 0, headers)
    assert.equal(listing.headers.get('Cache-Control'), 'no-store')
    assert.equal((await listing.json()).comments.length, 2)
    assert.equal((await get(page)).status, 403)
    assert.equal((await post({ page, parentId: comment.id })).status, 403)
    assert.equal((await post({ page: '/article', parentId: comment.id })).status, 400)
    const authorized = await privateMiddleware({
      env: { PRIVATE_PAGE_TOKEN: 'test-access' },
      request: new Request(`https://site.test${page}?token=${accessToken}`),
      next: async () => new Response('Private page'),
    })
    assert.equal(authorized.status, 200)
    const denied = await privateMiddleware({
      env: { PRIVATE_PAGE_TOKEN: 'test-access' },
      request: new Request(`https://site.test${page}`),
      next: async () => { assert.fail('Unauthorized request reached page') },
    })
    assert.equal(denied.status, 404)
  }
  assert.deepEqual((await (await get('/article')).json()).comments, [])
  assert.equal(db.prepare('SELECT count(*) AS count FROM comments').get().count, 8)
  assert.equal((await post({ page: '/private/secret', token: '' }, headers)).status, 400)
})

test('rejects invalid, cross-origin, and unverified submissions', async t => {
  const { post, db } = setup(t)
  for (const data of [{ name: ' ' }, { body: 'x'.repeat(4001) },
    { page: '/a/../private/secret' }, { page: '//other.test/a' },
    { page: '/article?token=x' }, { parentId: -1 }, { token: '' }]) {
    assert.equal((await post(data)).status, 400)
  }
  assert.equal((await post({}, { Origin: 'https://other.test' })).status, 403)
  for (const result of [{ success: false }, { success: true, hostname: 'other.test', action: 'comment' },
    { success: true, hostname: 'site.test', action: 'login' }]) {
    globalThis.fetch.mock.mockImplementation(async () => Response.json(result))
    assert.equal((await post()).status, 403)
  }
  assert.equal(db.prepare('SELECT count(*) AS count FROM comments').get().count, 0)
})

test('paginates without crossing pages or repeating rows', async t => {
  const { db, get } = setup(t)
  const insert = db.prepare('INSERT INTO comments (page, name, body) VALUES (?, ?, ?)')
  for (let i = 0; i < 53; i++) insert.run('/article', 'Guest', `Comment ${i}`)
  insert.run('/another', 'Guest', 'Different page')
  const first = await (await get()).json()
  assert.equal(first.comments.length, 50)
  assert.equal(first.hasMore, true)
  const second = await (await get('/article', first.comments.at(-1).id)).json()
  assert.equal(second.comments.length, 3)
  assert.equal(second.hasMore, false)
  assert.equal(second.comments[0].body, 'Comment 50')
})

test('fails closed on missing settings, oversized input, and verification outages', async t => {
  const { env, post } = setup(t)
  assert.equal((await post({ body: 'x'.repeat(25000) })).status, 413)
  globalThis.fetch.mock.mockImplementation(async () => { throw new Error('Network down') })
  assert.equal((await post()).status, 503)
  delete env.TURNSTILE_SECRET_KEY
  assert.equal((await post()).status, 503)
  delete env.COMMENTS_DB
  assert.equal((await post()).status, 503)
})

test('accepts dummy metadata only with a test secret on loopback and still verifies success', async t => {
  const { env, post } = setup(t)
  globalThis.fetch.mock.mockImplementation(async () => Response.json({ success: true, hostname: 'localhost', action: 'test' }))
  assert.equal((await post({}, {}, 'http://localhost:8788')).status, 403)
  env.TURNSTILE_SECRET_KEY = '1x0000000000000000000000000000000AA'
  assert.equal((await post({}, {}, 'http://localhost:8788')).status, 201)
  assert.equal((await post({}, {}, 'http://127.0.0.1:8788')).status, 201)
  assert.equal((await post()).status, 403)
  globalThis.fetch.mock.mockImplementation(async () => Response.json({ success: true, hostname: 'dummy-key-pass' }))
  assert.equal((await post({}, {}, 'http://localhost:8788')).status, 201)
  globalThis.fetch.mock.mockImplementation(async () => Response.json({ success: false, hostname: 'localhost', action: 'test' }))
  assert.equal((await post({}, {}, 'http://localhost:8788')).status, 403)
})
