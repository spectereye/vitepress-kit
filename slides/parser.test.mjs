import { describe, it, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import MarkdownIt from 'markdown-it'
import { slideStarts } from '../config/boundaries.mjs'
import { parseDeckDocument, validateDeckUrl } from './parser.mjs'
import {
  DECK_MARKER,
  discoverDecks,
  parseCliArgs,
  prepareDeckOutDir,
  resolveDeckOutDir,
  stageDeck,
} from './publish.mjs'

const slidesDir = path.dirname(fileURLToPath(import.meta.url))
const tempRoots = []
const tempJunctions = []

function makeTempDir(label) {
  const dir = path.join(slidesDir, '.slidev', `_test-${label}-${Date.now()}-${Math.random().toString(16).slice(2)}`)
  fs.mkdirSync(dir, { recursive: true })
  tempRoots.push(dir)
  return dir
}

function makeJunction(target, linkPath) {
  fs.mkdirSync(path.dirname(linkPath), { recursive: true })
  fs.symlinkSync(target, linkPath, 'junction')
  tempJunctions.push(linkPath)
}

function writeText(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, content, 'utf8')
}

after(() => {
  for (const link of tempJunctions) {
    fs.rmSync(link, { force: true })
  }
  for (const dir of tempRoots) {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe('parser', () => {
  it('returns null for regular articles without deck frontmatter', () => {
    assert.equal(parseDeckDocument('# Plain page\n\nNo frontmatter.\n'), null)
    assert.equal(parseDeckDocument('---\ntitle: Plain\n---\n\n# Plain\n'), null)
  })

  it('parses deck frontmatter, promotes slidev keys, omits VitePress keys, and handles CRLF', () => {
    const source = [
      '---',
      'title: Mesh review',
      'deck: /decks/mesh-review/',
      'outline: true',
      'date: 2026-12-23',
      'sidebar: false',
      'slidev:',
      '  theme: default',
      '  layout: default',
      '  fonts:',
      '    provider: none',
      '  drawings:',
      '    enabled: true',
      '---',
      '',
      '# Mesh review',
      '',
      '<MeshProbe />',
      '',
      '---',
      '',
      '<!-- @slide layout: center -->',
      '',
      '## Comparison',
      '',
      '| Element size | Displacement |',
      '| --- | --- |',
      '| 4 mm | 1.98 mm |',
      '',
      'The absolute change is $0.01$ mm.',
      '',
      '---',
      '',
      '## Conclusion',
      '',
      'Done.',
    ].join('\r\n')

    const parsed = parseDeckDocument(source, { sourcePath: 'docs/mesh-review.md' })
    assert.ok(parsed)
    assert.equal(parsed.slug, 'mesh-review')
    assert.equal(parsed.deckUrl, '/decks/mesh-review/')
    assert.equal(parsed.outline, true)
    assert.deepEqual(parsed.headmatter, {
      title: 'Mesh review',
      theme: 'default',
      layout: 'default',
      fonts: { provider: 'none' },
      drawings: { enabled: true },
    })
    for (const key of ['deck', 'outline', 'date', 'sidebar']) {
      assert.equal(key in parsed.headmatter, false)
    }
    assert.equal(parsed.slides.length, 3)
    assert.match(parsed.markdown, /---\nlayout: center\n---\n\n## Comparison/)
    assert.match(parsed.markdown, /---\n\n## Conclusion/)
    assert.match(parsed.markdown, /<MeshProbe \/>/)
    assert.match(parsed.markdown, /\$0\.01\$/)
    assert.doesNotMatch(parsed.markdown, /@slide/)
  })

  it('enforces shared top-level title over slidev.title and slide-0 @slide title', () => {
    const source = `---
title: Shared Title
deck: /decks/titles/
slidev:
  title: Nested Title
  theme: default
---

<!-- @slide title: Comment Title -->

# Heading
`
    const parsed = parseDeckDocument(source, { sourcePath: 'docs/titles.md' })
    assert.equal(parsed.headmatter.title, 'Shared Title')
    assert.match(parsed.markdown, /^---\ntitle: Shared Title\ntheme: default\n---/m)
  })

  it('preserves ***, tables, math, regular HTML comments, relative assets, and fenced examples', () => {
    const source = `---
title: Fences
deck: /decks/fences/
slidev:
  outline: true
---

# First

![Diagram](./fig.png)

***

\`\`\`markdown
---
----
<!-- @slide layout: cover -->
\`\`\`

<!-- speaker note -->

---

## Second
`
    const parsed = parseDeckDocument(source, { sourcePath: 'docs/fences.md' })
    assert.equal(parsed.outline, false)
    assert.equal(parsed.slides.length, 2)
    assert.match(parsed.markdown, /\*\*\*/)
    assert.match(parsed.markdown, /```markdown\n---\n----\n<!-- @slide layout: cover -->\n```/)
    assert.match(parsed.markdown, /!\[Diagram\]\(\.\/fig\.png\)/)
    assert.match(parsed.markdown, /<!-- speaker note -->/)
    assert.match(parsed.markdown, /---\n\n## Second/)
  })

  it('rewrites ordinary ---- and ----- rules to *** without splitting slides', () => {
    const source = `---
title: Rules
deck: /decks/rules/
---

# One

----

Still one.

-----

Also one.

\`\`\`md
----
\`\`\`

---

## Two
`
    const parsed = parseDeckDocument(source, { sourcePath: 'docs/rules.md' })
    assert.equal(parsed.slides.length, 2)
    assert.match(parsed.slides[0].content, /\*\*\*\n\nStill one\.\n\n\*\*\*\n\nAlso one\./)
    assert.match(parsed.slides[0].content, /```md\n----\n```/)
  })

  it('supports multi-line @slide YAML and slide-0 metadata', () => {
    const source = `---
title: Multi
deck: /decks/multi/
---

<!-- @slide
class: text-left
-->

# Slide One

---

<!-- @slide
layout: two-cols
clicks: 2
-->

## Slide Two
`
    const parsed = parseDeckDocument(source, { sourcePath: 'docs/multi.md' })
    assert.equal(parsed.headmatter.class, 'text-left')
    assert.deepEqual(parsed.slides[1].meta, { layout: 'two-cols', clicks: 2 })
    assert.match(parsed.markdown, /---\nlayout: two-cols\nclicks: 2\n---\n\n## Slide Two/)
  })

  it('rejects mid-slide @slide comments and invalid @slide YAML', () => {
    assert.throws(
      () => parseDeckDocument('---\ntitle: Bad\ndeck: /decks/bad/\n---\n\n# Heading\n\n<!-- @slide layout: center -->\n'),
      /slide boundary/
    )
    assert.throws(
      () => parseDeckDocument('---\ntitle: Bad\ndeck: /decks/bad/\n---\n\n<!-- @slide [invalid -->\n\n# Heading\n'),
      /Invalid YAML/
    )
  })

  it('validates deck URLs, Windows reserved slugs, and slidev frontmatter type', () => {
    for (const bad of [
      '../evil',
      '/decks/Bad_Slug/',
      '/decks/a/b/',
      '/other/x/',
      '',
      null,
      123,
      '/decks/con/',
      '/decks/prn/',
      '/decks/aux/',
      '/decks/nul/',
      '/decks/com1/',
      '/decks/lpt9/',
    ]) {
      assert.throws(() => validateDeckUrl(bad), /Invalid deck URL/)
    }
    assert.equal(validateDeckUrl('/decks/mesh-review-2/'), 'mesh-review-2')
    assert.throws(
      () => parseDeckDocument('---\ntitle: X\ndeck: /decks/x/\nslidev: nope\n---\n\n# X\n'),
      /Invalid "slidev"/
    )
  })

  it('splits on H1, H2, and --- without blank slides and preserves inner content', () => {
    const source = `---
title: Multi Heading
deck: /decks/multi-heading/
slidev:
  theme: default
  layout: default
---

# Overview

Intro paragraph.

### Detail stays here

***

| Col A | Col B |
| --- | --- |
| 1 | 2 |

\`\`\`markdown
# Not a slide
## Also not a slide
---
\`\`\`

## Second Section

Body 2.

## Third Section

Body 3.

# New Chapter

Chapter body.
`
    const parsed = parseDeckDocument(source, { sourcePath: 'docs/multi-heading.md' })
    assert.equal(parsed.slides.length, 4)
    assert.equal(parsed.headmatter.title, 'Multi Heading')
    assert.equal(parsed.headmatter.layout, 'default')
    assert.match(parsed.slides[0].content, /^# Overview/)
    assert.match(parsed.slides[0].content, /### Detail stays here/)
    assert.match(parsed.slides[0].content, /\*\*\*/)
    assert.match(parsed.slides[0].content, /\| Col A \| Col B \|/)
    assert.match(parsed.slides[0].content, /```markdown\n# Not a slide\n## Also not a slide\n---\n```/)
    assert.match(parsed.slides[1].content, /^## Second Section\n\nBody 2\.$/)
    assert.match(parsed.slides[2].content, /^## Third Section\n\nBody 3\.$/)
    assert.match(parsed.slides[3].content, /^# New Chapter\n\nChapter body\.$/)
  })

  it('treats adjacent ---, @slide metadata, and H1/H2 as one slide boundary', () => {
    const source = `---
title: Adjacent
deck: /decks/adjacent/
---

# First

---

<!-- @slide layout: center -->

## Rule Comment Heading

<!-- @slide layout: two-cols -->

## Comment Heading

<!-- @slide layout: quote -->

---

## Comment Rule Heading
`
    const parsed = parseDeckDocument(source, { sourcePath: 'docs/adjacent.md' })
    assert.equal(parsed.slides.length, 4)
    assert.deepEqual(parsed.slides[1].meta, { layout: 'center' })
    assert.equal(parsed.slides[1].content, '## Rule Comment Heading')
    assert.deepEqual(parsed.slides[2].meta, { layout: 'two-cols' })
    assert.equal(parsed.slides[2].content, '## Comment Heading')
    assert.deepEqual(parsed.slides[3].meta, { layout: 'quote' })
    assert.equal(parsed.slides[3].content, '## Comment Rule Heading')
    assert.match(parsed.markdown, /---\nlayout: center\n---\n\n## Rule Comment Heading/)
    assert.match(parsed.markdown, /---\nlayout: two-cols\n---\n\n## Comment Heading/)
    assert.match(parsed.markdown, /---\nlayout: quote\n---\n\n## Comment Rule Heading/)
    assert.doesNotMatch(parsed.markdown, /@slide/)
  })

  it('ignores leading script setup and HTML comments as slide starts while preserving them', () => {
    const source = `---
title: Script Setup
deck: /decks/script-setup/
---

<script setup lang="ts">
import Probe from './Probe.vue'
</script>

<!-- regular note -->

<!-- @slide layout: cover -->

# Title Slide

Content here.
`
    const parsed = parseDeckDocument(source, { sourcePath: 'docs/script-setup.md' })
    assert.equal(parsed.slides.length, 1)
    assert.equal(parsed.headmatter.layout, 'cover')
    assert.equal(parsed.headmatter.title, 'Script Setup')
    assert.match(parsed.slides[0].content, /<script setup lang="ts">\nimport Probe from '\.\/Probe\.vue'\n<\/script>/)
    assert.match(parsed.slides[0].content, /<!-- regular note -->/)
    assert.match(parsed.slides[0].content, /# Title Slide\n\nContent here\.$/)
    assert.doesNotMatch(parsed.slides[0].content, /@slide/)
  })

  it('produces no blank slides for leading, consecutive, and trailing --- rules', () => {
    const source = `---
title: Blank Rules
deck: /decks/blank-rules/
---

---

---

# Only One

---

---

## Only Two

---

---
`
    const parsed = parseDeckDocument(source, { sourcePath: 'docs/blank-rules.md' })
    assert.equal(parsed.slides.length, 2)
    assert.equal(parsed.slides[0].content, '# Only One')
    assert.equal(parsed.slides[1].content, '## Only Two')
  })

  it('rejects mid-slide @slide before paragraph/H3 and trailing @slide', () => {
    assert.throws(
      () => parseDeckDocument('---\ntitle: Bad\ndeck: /decks/bad/\n---\n\n# One\n\n<!-- @slide layout: center -->\n\nParagraph.\n'),
      /slide boundary/
    )
    assert.throws(
      () => parseDeckDocument('---\ntitle: Bad\ndeck: /decks/bad/\n---\n\n# One\n\n<!-- @slide layout: center -->\n\n### Sub\n'),
      /slide boundary/
    )
    assert.throws(
      () => parseDeckDocument('---\ntitle: Bad\ndeck: /decks/bad/\n---\n\n# One\n\n---\n\n<!-- @slide layout: center -->\n'),
      /slide boundary/
    )
    assert.throws(
      () => parseDeckDocument('---\ntitle: Bad\ndeck: /decks/bad/\n---\n\n# One\n\n<!-- @slide layout: center -->\n'),
      /slide boundary/
    )
  })
})

describe('slideStarts', () => {
  const md = new MarkdownIt({ html: true })

  it('detects top-level H1, H2, and --- starts while ignoring nested, H3+, and other rules', () => {
    const tokens = md.parse(
      [
        '---',
        '',
        '<script setup lang="ts">',
        'const x = 1',
        '</script>',
        '',
        '<!-- regular comment -->',
        '<!-- @slide layout: cover -->',
        '',
        '# First',
        '',
        '### Not a split',
        '',
        '***',
        '',
        '----',
        '',
        '> ## Quoted heading',
        '>',
        '> ---',
        '',
        '- ## Listed heading',
        '',
        '```md',
        '# Fenced H1',
        '## Fenced H2',
        '---',
        '```',
        '',
        '---',
        '---',
        '<!-- @slide layout: center -->',
        '## Second',
        '',
        'Paragraph before rule.',
        '',
        '---',
        '',
        '<MeshProbe />',
        '',
        '---',
        '',
        '<!-- a --> <p>mixed</p>',
        '',
        '---',
      ].join('\n'),
      {}
    )

    const starts = slideStarts(tokens)
    const descriptions = starts.map(i => `${tokens[i].type}:${tokens[i].tag || tokens[i].content.trim()}`)
    assert.deepEqual(descriptions, [
      'heading_open:h1',
      'heading_open:h2',
      'html_block:<MeshProbe />',
      'html_block:<!-- a --> <p>mixed</p>',
    ])
  })

  it('returns empty array for empty, rules-only, or non-content-only documents', () => {
    assert.deepEqual(slideStarts(md.parse('', {})), [])
    assert.deepEqual(slideStarts(md.parse('---\n\n---\n', {})), [])
    assert.deepEqual(
      slideStarts(md.parse('<script setup>\nconst a = 1\n</script>\n\n<!-- note -->\n<!-- @slide layout: end -->\n', {})),
      []
    )
  })
})

describe('publish helpers', () => {
  it('parses CLI commands, validates slugs, and rejects extra flags on build', () => {
    assert.deepEqual(parseCliArgs(['build']), { command: 'build', slug: null, extraArgs: [] })
    assert.deepEqual(parseCliArgs(['build', 'mesh-review']), {
      command: 'build',
      slug: 'mesh-review',
      extraArgs: [],
    })
    assert.deepEqual(parseCliArgs(['dev', 'mesh-review', '--port', '3030']), {
      command: 'dev',
      slug: 'mesh-review',
      extraArgs: ['--port', '3030'],
    })
    assert.deepEqual(parseCliArgs(['export', '--format', 'png']), {
      command: 'export',
      slug: null,
      extraArgs: ['--format', 'png'],
    })
    assert.throws(() => parseCliArgs(['clean']), /Usage:/)
    assert.throws(() => parseCliArgs(['build', 'Bad_Slug']), /Invalid deck slug/)
    assert.throws(() => parseCliArgs(['build', 'nul']), /reserved/)
    assert.throws(() => parseCliArgs(['build', '--out', '../other']), /Extra flags/)
    assert.throws(() => parseCliArgs(['build', 'mesh-review', '--base', '/']), /Extra flags/)
  })

  it('excludes hidden, private, public, node_modules, and dist directories', () => {
    const siteRoot = makeTempDir('discover')
    writeText(path.join(siteRoot, 'docs', 'ok.md'), '---\ntitle: Ok\ndeck: /decks/ok/\n---\n\n# Ok\n')
    writeText(path.join(siteRoot, 'docs', 'plain.md'), '# Plain\n')
    for (const excluded of ['.vitepress', '.hidden', 'private', 'public', 'node_modules', 'dist']) {
      writeText(
        path.join(siteRoot, 'docs', excluded, 'ignored.md'),
        `---\ntitle: Ignored\ndeck: /decks/ignored-${excluded.replace(/\W/g, '')}/\n---\n\n# No\n`
      )
    }
    assert.deepEqual(discoverDecks(siteRoot).map(d => d.slug), ['ok'])
  })

  it('rejects duplicate, invalid, and reserved slugs before writing', () => {
    const dupSite = makeTempDir('dup')
    writeText(path.join(dupSite, 'docs', 'a.md'), '---\ntitle: A\ndeck: /decks/same/\n---\n\n# A\n')
    writeText(path.join(dupSite, 'docs', 'sub', 'b.md'), '---\ntitle: B\ndeck: /decks/same/\n---\n\n# B\n')
    assert.throws(() => discoverDecks(dupSite), /Duplicate deck slug "same"/)

    const badSite = makeTempDir('bad')
    writeText(path.join(badSite, 'docs', 'bad.md'), '---\ntitle: Bad\ndeck: /decks/../escape/\n---\n\n# Bad\n')
    assert.throws(() => discoverDecks(badSite), /Invalid deck URL/)

    const resSite = makeTempDir('res')
    writeText(path.join(resSite, 'docs', 'con.md'), '---\ntitle: C\ndeck: /decks/con/\n---\n\n# C\n')
    assert.throws(() => discoverDecks(resSite), /reserved/)
  })

  it('resolves safe deck output subdirectories and rejects collisions with non-deck paths', () => {
    const siteRoot = makeTempDir('out')
    const resolved = resolveDeckOutDir(siteRoot, 'mesh-review')
    assert.equal(resolved.outDir, path.resolve(siteRoot, 'docs', '.vitepress', 'dist', 'decks', 'mesh-review'))
    assert.throws(() => resolveDeckOutDir(siteRoot, '../dist'), /Invalid deck slug/)
    assert.throws(() => resolveDeckOutDir(siteRoot, 'com1'), /reserved/)

    // Missing directory is allowed
    assert.equal(prepareDeckOutDir(siteRoot, 'mesh-review').outDir, resolved.outDir)

    // Matching marker is allowed
    writeText(path.join(resolved.outDir, DECK_MARKER), 'mesh-review\n')
    assert.equal(prepareDeckOutDir(siteRoot, 'mesh-review').outDir, resolved.outDir)

    // Mismatched marker is rejected
    writeText(path.join(resolved.outDir, DECK_MARKER), 'other-deck\n')
    assert.throws(() => prepareDeckOutDir(siteRoot, 'mesh-review'), /owned by "other-deck"/)

    // Existing directory without marker is rejected and preserved
    const foreignDir = path.resolve(siteRoot, 'docs', '.vitepress', 'dist', 'decks', 'foreign')
    const keepFile = path.join(foreignDir, 'keep.txt')
    writeText(keepFile, 'preserve')
    assert.throws(() => prepareDeckOutDir(siteRoot, 'foreign'), /non-deck directory/)
    assert.equal(fs.readFileSync(keepFile, 'utf8'), 'preserve')

    // Existing file at deck output path is rejected
    const filePath = path.resolve(siteRoot, 'docs', '.vitepress', 'dist', 'decks', 'afile')
    writeText(filePath, 'data')
    assert.throws(() => prepareDeckOutDir(siteRoot, 'afile'), /non-directory/)
  })

  it('rejects junctions on output and staging paths without touching targets', () => {
    const siteRoot = makeTempDir('junc-site')
    const stageHost = makeTempDir('junc-stage')
    const targetDir = makeTempDir('junc-target')
    const sentinel = path.join(targetDir, 'sentinel.txt')
    writeText(sentinel, 'untouched')

    const meshProbe = path.join(stageHost, 'MeshProbe.vue')
    const slideTop = path.join(stageHost, 'slide-top.vue')
    writeText(meshProbe, '<template><div /></template>\n')
    writeText(slideTop, '<template><nav /></template>\n')
    writeText(path.join(siteRoot, 'docs', 'deck.md'), '---\ntitle: D\ndeck: /decks/demo/\n---\n\n# D\n')
    const [deck] = discoverDecks(siteRoot)

    // Output junction at dist/decks/demo
    const demoOut = path.join(siteRoot, 'docs', '.vitepress', 'dist', 'decks', 'demo')
    makeJunction(targetDir, demoOut)
    assert.throws(() => prepareDeckOutDir(siteRoot, 'demo'), /symlink\/junction/)
    assert.equal(fs.readFileSync(sentinel, 'utf8'), 'untouched')

    // Output junction at parent dist/decks
    const siteRoot2 = makeTempDir('junc-site2')
    makeJunction(targetDir, path.join(siteRoot2, 'docs', '.vitepress', 'dist', 'decks'))
    assert.throws(() => prepareDeckOutDir(siteRoot2, 'demo'), /symlink\/junction/)
    assert.equal(fs.readFileSync(sentinel, 'utf8'), 'untouched')

    // Staging junction at .slidev/<site>/demo
    const siteName = path.basename(siteRoot)
    makeJunction(targetDir, path.join(stageHost, '.slidev', siteName, 'demo'))
    assert.throws(
      () => stageDeck(deck, { siteRoot, slidesDir: stageHost, meshProbeSource: meshProbe, slideTopSource: slideTop }),
      /symlink\/junction/
    )
    assert.equal(fs.readFileSync(sentinel, 'utf8'), 'untouched')

    // Staging junction at parent .slidev/<site>
    const stageHost2 = makeTempDir('junc-stage2')
    makeJunction(targetDir, path.join(stageHost2, '.slidev', siteName))
    assert.throws(
      () => stageDeck(deck, { siteRoot, slidesDir: stageHost2, meshProbeSource: meshProbe, slideTopSource: slideTop }),
      /symlink\/junction/
    )
    assert.equal(fs.readFileSync(sentinel, 'utf8'), 'untouched')
  })

  it('stages nested docs with relative assets, MeshProbe.vue, and conditional slide-top.vue', () => {
    const siteRoot = makeTempDir('site')
    const stageBase = makeTempDir('stage-host')
    const meshProbe = path.join(stageBase, 'MeshProbe.vue')
    const slideTop = path.join(stageBase, 'slide-top.vue')
    writeText(meshProbe, '<template><div /></template>\n')
    writeText(slideTop, '<template><nav /></template>\n')

    writeText(path.join(siteRoot, 'docs', 'shared', 'a.svg'), '<svg/>')
    writeText(path.join(siteRoot, 'docs', 'guide', 'fig.png'), 'png-bytes')
    writeText(path.join(siteRoot, 'docs', 'public', 'logo.txt'), 'logo')
    writeText(
      path.join(siteRoot, 'docs', 'guide', 'with-outline.md'),
      '---\ntitle: With\ndeck: /decks/with-outline/\noutline: true\n---\n\n![f](./fig.png)\n![s](../shared/a.svg)\n'
    )
    writeText(
      path.join(siteRoot, 'docs', 'guide', 'no-outline.md'),
      '---\ntitle: Without\ndeck: /decks/no-outline/\noutline: false\n---\n\n# Slide\n'
    )

    const decks = discoverDecks(siteRoot)
    const stagedWith = stageDeck(decks.find(d => d.slug === 'with-outline'), {
      siteRoot,
      slidesDir: stageBase,
      meshProbeSource: meshProbe,
      slideTopSource: slideTop,
    })
    assert.equal(fs.existsSync(stagedWith.entryFile), true)
    assert.equal(fs.existsSync(path.join(stagedWith.entryDir, 'fig.png')), true)
    assert.equal(fs.existsSync(path.join(stagedWith.stageRoot, 'shared', 'a.svg')), true)
    assert.equal(fs.existsSync(path.join(stagedWith.entryDir, 'public', 'logo.txt')), true)
    assert.equal(fs.existsSync(path.join(stagedWith.entryDir, 'components', 'MeshProbe.vue')), true)
    assert.equal(fs.existsSync(path.join(stagedWith.entryDir, 'slide-top.vue')), true)
    assert.match(fs.readFileSync(path.join(stagedWith.entryDir, 'styles/index.css'), 'utf8'), /#slide-container/)

    const stagedNo = stageDeck(decks.find(d => d.slug === 'no-outline'), {
      siteRoot,
      slidesDir: stageBase,
      meshProbeSource: meshProbe,
      slideTopSource: slideTop,
    })
    assert.equal(fs.existsSync(path.join(stagedNo.entryDir, 'components', 'MeshProbe.vue')), true)
    assert.equal(fs.existsSync(path.join(stagedNo.entryDir, 'slide-top.vue')), false)
  })
})
