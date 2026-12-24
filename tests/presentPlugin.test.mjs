import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { copyPresentDist, resolvePresentAsset } from '../config/presentPlugin.mjs'

test('resolvePresentAsset serves valid assets, redirects bare prefix, and blocks traversal', t => {
  const root = mkdtempSync(join(tmpdir(), 'vpk-present-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  mkdirSync(join(root, 'assets'), { recursive: true })
  writeFileSync(join(root, 'index.html'), '<html>ok</html>')
  writeFileSync(join(root, 'assets', 'app.js'), 'console.log(1)')

  assert.deepEqual(resolvePresentAsset('/_present?page=/a.html', root), { redirect: '/_present/?page=/a.html' })
  assert.equal(resolvePresentAsset('/other', root), null)
  assert.equal(resolvePresentAsset('/_present/', root).contentType, 'text/html; charset=utf-8')
  assert.equal(resolvePresentAsset('/_present/index.html?page=/a.html', root).filePath, join(root, 'index.html'))
  assert.equal(resolvePresentAsset('/_present/assets/app.js', root).contentType, 'text/javascript; charset=utf-8')
  assert.equal(resolvePresentAsset('/_present/missing.js', root).status, 404)
  assert.equal(resolvePresentAsset('/_present/../secret', root).status, 403)
  assert.equal(resolvePresentAsset('/_present/%2e%2e/secret', root).status, 403)
  assert.equal(resolvePresentAsset('/_present/a%5cb', root).status, 403)
  assert.equal(resolvePresentAsset('/_present/%ZZ', root).status, 400)
})

test('copyPresentDist copies viewer cleanly and fails when source is missing', t => {
  const root = mkdtempSync(join(tmpdir(), 'vpk-copy-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const src = join(root, 'present')
  const out = join(root, 'dist')
  mkdirSync(src, { recursive: true })
  mkdirSync(join(out, '_present'), { recursive: true })
  writeFileSync(join(src, 'index.html'), '<html>viewer</html>')
  writeFileSync(join(out, '_present', 'stale.js'), 'old')

  const dest = copyPresentDist(out, src)
  assert.equal(dest, join(out, '_present'))
  assert.equal(readFileSync(join(dest, 'index.html'), 'utf8'), '<html>viewer</html>')
  assert.equal(existsSync(join(dest, 'stale.js')), false)
  assert.throws(() => copyPresentDist(out, join(root, 'missing')), /not found/)
})
