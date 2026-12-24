import MarkdownIt from 'markdown-it'
import YAML from 'yaml'
import { isNonContent, isSlideRule, slideStarts } from '../config/boundaries.mjs'

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const DECK_URL_RE = /^\/decks\/([a-z0-9]+(?:-[a-z0-9]+)*)\/$/
export const SLIDE_COMMENT_RE = /^\s*<!--\s*@slide\b([^]*?)-->\s*$/

const WINDOWS_RESERVED_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i
const FRONTMATTER_OPEN_RE = /^---[ \t]*$/
const FRONTMATTER_CLOSE_RE = /^(?:---|\.\.\.)[ \t]*$/
const mdParser = new MarkdownIt({ html: true })

function isPlainObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseYamlMapping(raw, label) {
  if (!raw || !raw.trim()) return {}
  let parsed
  try {
    parsed = YAML.parse(raw)
  } catch (err) {
    throw new Error(`Invalid YAML in ${label}: ${err.message}`)
  }
  if (parsed === null || parsed === undefined) return {}
  if (!isPlainObject(parsed)) {
    throw new Error(`Expected a YAML mapping in ${label}`)
  }
  return parsed
}

function trimBlankLines(lines) {
  let start = 0
  let end = lines.length
  while (start < end && lines[start].trim() === '') start++
  while (end > start && lines[end - 1].trim() === '') end--
  return lines.slice(start, end).join('\n')
}

function formatSlide(meta, content, isFirst) {
  if (Object.keys(meta).length > 0) {
    const fm = `---\n${YAML.stringify(meta).trimEnd()}\n---`
    return content ? `${fm}\n\n${content}` : fm
  }
  if (isFirst) return content
  return content ? `---\n\n${content}` : '---'
}

/**
 * Validate a deck slug (lowercase alphanumeric/hyphen, non-reserved on Windows).
 * @param {unknown} slug
 * @param {string} [sourcePath]
 * @returns {string}
 */
export function validateSlug(slug, sourcePath = '<input>') {
  if (typeof slug !== 'string' || !SLUG_RE.test(slug)) {
    throw new Error(
      `Invalid deck slug "${slug}" in ${sourcePath}: expected lowercase alphanumeric words separated by hyphens`
    )
  }
  if (WINDOWS_RESERVED_RE.test(slug)) {
    throw new Error(
      `Invalid deck slug "${slug}" in ${sourcePath}: "${slug}" is a Windows reserved device name`
    )
  }
  return slug
}

/**
 * Validate a deck URL of the form `/decks/<slug>/` and return the slug.
 * @param {unknown} deckUrl
 * @param {string} [sourcePath]
 * @returns {string}
 */
export function validateDeckUrl(deckUrl, sourcePath = '<input>') {
  if (typeof deckUrl !== 'string') {
    throw new Error(`Invalid deck URL in ${sourcePath}: expected string "/decks/<slug>/"`)
  }
  const match = DECK_URL_RE.exec(deckUrl)
  if (!match) {
    throw new Error(
      `Invalid deck URL "${deckUrl}" in ${sourcePath}: expected "/decks/<lowercase-hyphen-slug>/"`
    )
  }
  if (WINDOWS_RESERVED_RE.test(match[1])) {
    throw new Error(
      `Invalid deck URL "${deckUrl}" in ${sourcePath}: "${match[1]}" is a Windows reserved device name`
    )
  }
  return match[1]
}

/**
 * Extract leading YAML frontmatter without mutating the document body.
 * @param {string} source
 * @param {string} [sourcePath]
 * @returns {{ frontmatter: Record<string, unknown> | null, body: string, bodyStartLine: number }}
 */
export function extractFrontmatter(source, sourcePath = '<input>') {
  const normalized = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const lines = normalized.split('\n')

  if (!FRONTMATTER_OPEN_RE.test(lines[0] ?? '')) {
    return { frontmatter: null, body: normalized, bodyStartLine: 0 }
  }

  let closeIndex = -1
  for (let i = 1; i < lines.length; i++) {
    if (FRONTMATTER_CLOSE_RE.test(lines[i])) {
      closeIndex = i
      break
    }
  }

  if (closeIndex === -1) {
    return { frontmatter: null, body: normalized, bodyStartLine: 0 }
  }

  const frontmatter = parseYamlMapping(lines.slice(1, closeIndex).join('\n'), `frontmatter of ${sourcePath}`)
  return { frontmatter, body: lines.slice(closeIndex + 1).join('\n'), bodyStartLine: closeIndex + 1 }
}

/**
 * Parse a VitePress deck-enabled Markdown article into a Slidev presentation.
 * Returns `null` for regular pages without a `deck` frontmatter field.
 * @param {string} source
 * @param {{ sourcePath?: string }} [options]
 */
export function parseDeckDocument(source, { sourcePath = '<input>' } = {}) {
  const { frontmatter, body, bodyStartLine } = extractFrontmatter(source, sourcePath)
  if (!frontmatter || frontmatter.deck === undefined || frontmatter.deck === null) {
    return null
  }

  const slug = validateDeckUrl(frontmatter.deck, sourcePath)

  const slidevConfig = frontmatter.slidev
  if (slidevConfig !== undefined && slidevConfig !== null && !isPlainObject(slidevConfig)) {
    throw new Error(`Invalid "slidev" frontmatter in ${sourcePath}: expected a YAML mapping`)
  }

  const tokens = mdParser.parse(body, {}).filter(t => t.level === 0 && t.nesting !== -1 && t.map)
  const starts = new Set(slideStarts(tokens))
  const lines = body.split('\n')
  const slides = []
  let pending = {}
  let metaLine = 0
  let firstLine = 0

  // Keep original source lines (including fences and speaker notes) between boundaries.
  for (const [i, token] of tokens.entries()) {
    const [line, end] = token.map
    const metadata = token.type === 'html_block' && SLIDE_COMMENT_RE.exec(token.content)
    if (metadata || isSlideRule(token)) {
      if (metadata) {
        metaLine = bodyStartLine + line + 1
        Object.assign(pending, parseYamlMapping(metadata[1], '@slide at ' + sourcePath + ':' + metaLine))
      }
      lines.fill('', line, end)
      continue
    }
    if (token.type === 'hr' && lines[line].trim().startsWith('---')) lines[line] = '***'
    if (isNonContent(token)) continue
    if (!starts.has(i)) {
      if (metaLine) throw new Error('Expected a slide boundary at ' + sourcePath + ':' + metaLine)
      continue
    }
    if (slides.length) {
      slides.at(-1).content = trimBlankLines(lines.slice(firstLine, line))
      firstLine = line
    }
    slides.push({ meta: pending })
    pending = {}
    metaLine = 0
  }
  if (metaLine) throw new Error('Expected a slide boundary at ' + sourcePath + ':' + metaLine)
  if (!slides.length) slides.push({ meta: {} })
  slides.at(-1).content = trimBlankLines(lines.slice(firstLine))

  const finalHeadmatter = { ...(slidevConfig || {}), ...slides[0].meta }
  if (frontmatter.title !== undefined) finalHeadmatter.title = frontmatter.title

  const parts = [formatSlide(finalHeadmatter, slides[0].content, true)]
  for (let i = 1; i < slides.length; i++) {
    parts.push(formatSlide(slides[i].meta, slides[i].content, false))
  }

  return {
    slug,
    deckUrl: frontmatter.deck,
    title: frontmatter.title,
    outline: frontmatter.outline === true,
    headmatter: finalHeadmatter,
    slides,
    markdown: `${parts.filter(Boolean).join('\n\n')}\n`,
  }
}
