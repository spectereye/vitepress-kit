import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { assertNoSymlinkPath } from './publish.mjs'

const kitRoot = resolve(import.meta.dirname, '..')
const out = resolve(kitRoot, 'dist/present')
assertNoSymlinkPath(kitRoot, ['dist', 'present', '.viewer'])

if (existsSync(out)) {
  if (readdirSync(out).length && !existsSync(resolve(out, '.viewer'))) {
    throw new Error('Reserved presentation folder already contains unrelated files')
  }
  rmSync(out, { recursive: true, force: true })
}

execFileSync(process.execPath, [
  'node_modules/@slidev/cli/bin/slidev.mjs', 'build', 'viewer/slides.md',
  '--out', out, '--base', '/_present/', '--router-mode', 'hash',
], { cwd: import.meta.dirname, stdio: 'inherit' })
writeFileSync(resolve(out, '.viewer'), '')
