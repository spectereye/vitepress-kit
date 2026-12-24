import fs from 'node:fs'
import path from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { parseDeckDocument, SLUG_RE, validateSlug } from './parser.mjs'

export { SLUG_RE }
export const EXCLUDED_DIRS = new Set(['private', 'public', 'node_modules', 'dist'])
export const DECK_MARKER = '.slidev-deck'

const PUBLIC_EXCLUDED_DIRS = new Set(['private', '_present'])
const VALID_COMMANDS = new Set(['build', 'dev', 'export'])
const DEFAULT_SLIDES_DIR = path.dirname(fileURLToPath(import.meta.url))
const DEFAULT_REPO_ROOT = path.resolve(DEFAULT_SLIDES_DIR, '..')
const DEFAULT_SLIDEV_BIN = path.join(DEFAULT_SLIDES_DIR, 'node_modules', '@slidev', 'cli', 'bin', 'slidev.mjs')
const DEFAULT_MESH_PROBE = path.join(DEFAULT_REPO_ROOT, 'common', 'MeshProbe.vue')
const DEFAULT_SLIDE_TOP = path.join(DEFAULT_SLIDES_DIR, 'slide-top.vue')

function isInsideDir(parentDir, targetPath) {
  const rel = path.relative(path.resolve(parentDir), path.resolve(targetPath))
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}

function lstatIfExists(targetPath) {
  try {
    return fs.lstatSync(targetPath)
  } catch (err) {
    if (err.code === 'ENOENT') return null
    throw err
  }
}

/**
 * Reject any symlink or junction along `baseDir` and `relSegments`, and ensure
 * the deepest existing ancestor stays within `baseDir`'s real path.
 * @param {string} baseDir
 * @param {string[]} relSegments
 */
export function assertNoSymlinkPath(baseDir, relSegments) {
  const resolvedBase = path.resolve(baseDir)
  const baseStat = lstatIfExists(resolvedBase)
  if (baseStat?.isSymbolicLink()) {
    throw new Error(`Refusing to traverse symlink/junction: ${resolvedBase}`)
  }

  let current = resolvedBase
  let deepestExisting = baseStat ? resolvedBase : null

  for (let i = 0; i < relSegments.length; i++) {
    current = path.join(current, relSegments[i])
    const stat = lstatIfExists(current)
    if (!stat) break
    if (stat.isSymbolicLink()) {
      throw new Error(`Refusing to traverse symlink/junction: ${current}`)
    }
    if (i < relSegments.length - 1 && !stat.isDirectory()) {
      throw new Error(`Expected directory in path: ${current}`)
    }
    deepestExisting = current
  }

  if (baseStat && deepestExisting) {
    const realBase = fs.realpathSync(resolvedBase)
    const realDeepest = fs.realpathSync(deepestExisting)
    if (realDeepest !== realBase && !isInsideDir(realBase, realDeepest)) {
      throw new Error(`Path escapes base directory: ${deepestExisting}`)
    }
  }
}

/**
 * Parse CLI arguments: `<build|dev|export> [slug] [...slidevArgs]`.
 * Extra arguments are rejected for `build` to protect output and base invariants.
 * @param {string[]} argv
 */
export function parseCliArgs(argv) {
  const command = argv[0]
  if (!VALID_COMMANDS.has(command)) {
    throw new Error('Usage: node ../../slides/publish.mjs <build|dev|export> [slug] [slidev args...]')
  }

  let slug = null
  let extraArgs = argv.slice(1)
  if (argv[1] && !argv[1].startsWith('-')) {
    slug = validateSlug(argv[1], 'CLI argument')
    extraArgs = argv.slice(2)
  }

  if (command === 'build' && extraArgs.length > 0) {
    throw new Error(`Extra flags are not allowed for "build": ${extraArgs.join(' ')}`)
  }

  return { command, slug, extraArgs }
}

function walkFiles(rootDir, { excludeDirs = new Set(), filter = () => true } = {}) {
  const results = []
  function walk(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      if (entry.isSymbolicLink() || entry.name.startsWith('.')) continue
      const fullPath = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (excludeDirs.has(entry.name.toLowerCase())) continue
        walk(fullPath)
      } else if (entry.isFile() && filter(entry.name)) {
        results.push(fullPath)
      }
    }
  }
  walk(rootDir)
  return results
}

function copyFiles(srcDir, destDir, opts) {
  for (const src of walkFiles(srcDir, opts)) {
    const dest = path.join(destDir, path.relative(srcDir, src))
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.copyFileSync(src, dest)
  }
}

/**
 * Scan public Markdown files under `<siteRoot>/docs`, validate all slugs and
 * reject collisions before any staging or build output writes occur.
 * @param {string} siteRoot
 */
export function discoverDecks(siteRoot) {
  const docsDir = path.join(siteRoot, 'docs')
  if (!fs.existsSync(docsDir)) throw new Error(`Docs directory not found: ${docsDir}`)
  assertNoSymlinkPath(siteRoot, ['docs'])

  const mdFiles = walkFiles(docsDir, {
    excludeDirs: EXCLUDED_DIRS,
    filter: name => name.toLowerCase().endsWith('.md'),
  })

  const decks = []
  const seenBySlug = new Map()
  for (const sourcePath of mdFiles) {
    const relSourcePath = path.relative(siteRoot, sourcePath).replaceAll('\\', '/')
    const parsed = parseDeckDocument(fs.readFileSync(sourcePath, 'utf8'), { sourcePath: relSourcePath })
    if (!parsed) continue

    const existing = seenBySlug.get(parsed.slug)
    if (existing) {
      throw new Error(`Duplicate deck slug "${parsed.slug}" in ${existing} and ${relSourcePath}`)
    }
    seenBySlug.set(parsed.slug, relSourcePath)

    decks.push({
      ...parsed,
      sourcePath,
      relSourcePath,
      relDir: path.relative(docsDir, path.dirname(sourcePath)) || '.',
    })
  }

  return decks.sort((a, b) => a.slug.localeCompare(b.slug))
}

/**
 * Compute and validate the dedicated output directory `<siteRoot>/docs/.vitepress/dist/decks/<slug>`.
 * @param {string} siteRoot
 * @param {string} slug
 */
export function resolveDeckOutDir(siteRoot, slug) {
  validateSlug(slug)
  const distDir = path.resolve(siteRoot, 'docs', '.vitepress', 'dist')
  const decksDir = path.resolve(distDir, 'decks')
  const outDir = path.resolve(decksDir, slug)

  if (
    path.dirname(outDir) !== decksDir ||
    path.basename(outDir) !== slug ||
    outDir === distDir ||
    outDir === decksDir
  ) {
    throw new Error(`Unsafe deck output path resolved for slug "${slug}": ${outDir}`)
  }

  return { distDir, decksDir, outDir }
}

/**
 * Validate output path safety (no symlinks/junctions and no collision with an
 * existing non-deck file or directory) before cleaning or writing.
 * @param {string} siteRoot
 * @param {string} slug
 */
export function prepareDeckOutDir(siteRoot, slug) {
  const target = resolveDeckOutDir(siteRoot, slug)
  assertNoSymlinkPath(siteRoot, ['docs', '.vitepress', 'dist', 'decks', slug])

  const outStat = lstatIfExists(target.outDir)
  if (outStat) {
    if (!outStat.isDirectory()) {
      throw new Error(`Refusing to overwrite non-directory output path: ${target.outDir}`)
    }
    const markerPath = path.join(target.outDir, DECK_MARKER)
    const markerStat = lstatIfExists(markerPath)
    if (!markerStat || markerStat.isSymbolicLink() || !markerStat.isFile()) {
      throw new Error(`Refusing to overwrite existing non-deck directory: ${target.outDir}`)
    }
    const owner = fs.readFileSync(markerPath, 'utf8').trim()
    if (owner !== slug) {
      throw new Error(`Refusing to overwrite deck directory owned by "${owner}" for "${slug}": ${target.outDir}`)
    }
  }

  return target
}

function syncOutlineFile(entryDir, outline, slideTopSource) {
  const dest = path.join(entryDir, 'slide-top.vue')
  if (outline === true) {
    if (!fs.existsSync(slideTopSource)) throw new Error(`Outline component not found: ${slideTopSource}`)
    fs.copyFileSync(slideTopSource, dest)
  } else if (fs.existsSync(dest)) {
    fs.rmSync(dest, { force: true })
  }
}

/**
 * Stage a parsed deck under `<slidesDir>/.slidev/<site>/<slug>` preserving
 * relative docs assets, registering MeshProbe.vue, and copying slide-top.vue
 * when top-level `outline: true`.
 */
export function stageDeck(
  deck,
  {
    siteRoot,
    slidesDir = DEFAULT_SLIDES_DIR,
    meshProbeSource = DEFAULT_MESH_PROBE,
    slideTopSource = DEFAULT_SLIDE_TOP,
  }
) {
  validateSlug(deck.slug)
  if (!fs.existsSync(meshProbeSource)) throw new Error(`Shared component not found: ${meshProbeSource}`)

  const stageBase = path.resolve(slidesDir, '.slidev')
  const siteName = path.basename(path.resolve(siteRoot))
  const stageRoot = path.resolve(stageBase, siteName, deck.slug)

  if (!isInsideDir(stageBase, stageRoot)) {
    throw new Error(`Unsafe staging directory resolved: ${stageRoot}`)
  }
  assertNoSymlinkPath(slidesDir, ['.slidev', siteName, deck.slug])
  assertNoSymlinkPath(siteRoot, ['docs'])

  fs.rmSync(stageRoot, { recursive: true, force: true })
  fs.mkdirSync(stageRoot, { recursive: true })

  const docsDir = path.join(siteRoot, 'docs')
  copyFiles(docsDir, stageRoot, {
    excludeDirs: EXCLUDED_DIRS,
    filter: name => !name.toLowerCase().endsWith('.md'),
  })

  const entryDir = deck.relDir && deck.relDir !== '.' ? path.join(stageRoot, deck.relDir) : stageRoot
  fs.mkdirSync(entryDir, { recursive: true })

  const entryFile = path.join(entryDir, 'slides.md')
  fs.writeFileSync(entryFile, deck.markdown, 'utf8')

  const publicDir = path.join(docsDir, 'public')
  if (fs.existsSync(publicDir)) {
    assertNoSymlinkPath(siteRoot, ['docs', 'public'])
    copyFiles(publicDir, path.join(entryDir, 'public'), { excludeDirs: PUBLIC_EXCLUDED_DIRS })
  }

  const componentsDir = path.join(entryDir, 'components')
  fs.mkdirSync(componentsDir, { recursive: true })
  fs.copyFileSync(meshProbeSource, path.join(componentsDir, 'MeshProbe.vue'))

  const styles = path.join(entryDir, 'styles')
  fs.mkdirSync(styles, { recursive: true })
  fs.appendFileSync(path.join(styles, 'index.css'), '\n' + fs.readFileSync(path.join(DEFAULT_SLIDES_DIR, 'viewer/styles/index.css'), 'utf8'))
  syncOutlineFile(entryDir, deck.outline, slideTopSource)

  return { stageRoot, entryDir, entryFile }
}

function selectDecks(decks, command, slug) {
  if (slug) {
    const match = decks.find(deck => deck.slug === slug)
    if (!match) {
      throw new Error(`Deck "${slug}" not found. Available decks: ${decks.map(d => d.slug).join(', ') || '(none)'}`)
    }
    return [match]
  }
  if (decks.length === 0) {
    if (command === 'build') return []
    throw new Error('No deck-enabled Markdown documents found under docs/')
  }
  if (command === 'dev' && decks.length > 1) {
    throw new Error(`Multiple decks found (${decks.map(d => d.slug).join(', ')}). Specify a slug: publish.mjs dev <slug>`)
  }
  return decks
}

function runSlidevSync(args, slidesDir, slidevBin) {
  const result = spawnSync(process.execPath, [slidevBin, ...args], { cwd: slidesDir, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`Slidev exited with status ${result.status}`)
}

/**
 * Execute the Slidev publishing CLI command.
 * @param {string[]} argv
 * @param {{ siteRoot?: string, slidesDir?: string, slidevBin?: string, meshProbeSource?: string, slideTopSource?: string }} [options]
 */
export async function runPublish(
  argv,
  {
    siteRoot = process.cwd(),
    slidesDir = DEFAULT_SLIDES_DIR,
    slidevBin = DEFAULT_SLIDEV_BIN,
    meshProbeSource = DEFAULT_MESH_PROBE,
    slideTopSource = DEFAULT_SLIDE_TOP,
  } = {}
) {
  const { command, slug, extraArgs } = parseCliArgs(argv)
  const selected = selectDecks(discoverDecks(siteRoot), command, slug)

  if (selected.length === 0) {
    console.log('No opted-in decks found; skipping Slidev build.')
    return
  }
  if (!fs.existsSync(slidevBin)) throw new Error(`Slidev CLI not found: ${slidevBin}`)

  const stageOpts = { siteRoot, slidesDir, meshProbeSource, slideTopSource }

  if (command === 'build') {
    const targets = selected.map(deck => ({ deck, ...prepareDeckOutDir(siteRoot, deck.slug) }))
    if (!fs.existsSync(targets[0].distDir)) {
      throw new Error(`VitePress dist directory not found: ${targets[0].distDir}. Build VitePress first.`)
    }

    for (const { deck, decksDir, outDir } of targets) {
      const { entryFile } = stageDeck(deck, stageOpts)
      fs.rmSync(outDir, { recursive: true, force: true })
      fs.mkdirSync(decksDir, { recursive: true })
      console.log(`Building deck "${deck.slug}" -> ${outDir}`)
      runSlidevSync(
        ['build', entryFile, '--base', deck.deckUrl, '--out', outDir, '--router-mode', 'hash'],
        slidesDir,
        slidevBin
      )
      fs.writeFileSync(path.join(outDir, DECK_MARKER), `${deck.slug}\n`, 'utf8')
    }
    return
  }

  if (command === 'export') {
    const siteName = path.basename(path.resolve(siteRoot))
    assertNoSymlinkPath(slidesDir, ['.slidev', 'exports', siteName])
    const exportsDir = path.join(slidesDir, '.slidev', 'exports', siteName)
    fs.mkdirSync(exportsDir, { recursive: true })
    const hasOutput = extraArgs.some(arg => arg === '--output' || arg.startsWith('--output='))

    for (const deck of selected) {
      const { entryFile } = stageDeck(deck, stageOpts)
      const args = ['export', entryFile]
      if (!hasOutput) args.push('--output', path.join(exportsDir, `${deck.slug}.pdf`))
      args.push(...extraArgs)
      console.log(`Exporting deck "${deck.slug}"`)
      runSlidevSync(args, slidesDir, slidevBin)
    }
    return
  }

  const deck = selected[0]
  const { entryDir, entryFile } = stageDeck(deck, stageOpts)
  console.log(`Starting Slidev dev server for "${deck.slug}" (${deck.relSourcePath})`)

  const child = spawn(process.execPath, [slidevBin, entryFile, ...extraArgs], { cwd: slidesDir, stdio: 'inherit' })
  let timer = null
  const watcher = fs.watch(deck.sourcePath, () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      try {
        const parsed = parseDeckDocument(fs.readFileSync(deck.sourcePath, 'utf8'), {
          sourcePath: deck.relSourcePath,
        })
        if (!parsed) {
          console.warn(`Skipped sync: "deck" frontmatter removed from ${deck.relSourcePath}`)
          return
        }
        fs.writeFileSync(entryFile, parsed.markdown, 'utf8')
        syncOutlineFile(entryDir, parsed.outline, slideTopSource)
      } catch (err) {
        console.error(`Failed to re-sync ${deck.relSourcePath}: ${err.message}`)
      }
    }, 100)
  })

  const cleanup = () => {
    clearTimeout(timer)
    watcher.close()
  }
  process.once('SIGINT', () => { cleanup(); child.kill('SIGINT') })
  process.once('SIGTERM', () => { cleanup(); child.kill('SIGTERM') })

  await new Promise((resolve, reject) => {
    child.once('error', err => { cleanup(); reject(err) })
    child.once('exit', code => {
      cleanup()
      if (code && code !== 0) reject(new Error(`Slidev dev exited with status ${code}`))
      else resolve()
    })
  })
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMain) {
  runPublish(process.argv.slice(2)).catch(err => {
    console.error(err.message)
    process.exit(1)
  })
}
