const PURE_HTML_COMMENT_RE = /^\s*(?:<!--[\s\S]*?-->\s*)+$/
const SCRIPT_SETUP_RE = /^\s*<script\b[^>]*\s+setup(?=[\s=/>])[^>]*>[\s\S]*?<\/script>\s*$/i

/** Match executable JS/TS calculation fence info strings (e.g. `js exec`, `js calc show`, `ts exec fold`). */
export const EXEC_FENCE_RE = /^(js|javascript|ts|typescript)\s+(?:exec|calc)(?:\s+(hide|show|fold))?(?:\s|$)/i

/**
 * Parse an executable calculation fence info string.
 * @param {string} [info] Fence info string.
 * @returns {{ lang: 'js' | 'ts', visibility: 'hide' | 'show' | 'fold' } | null}
 */
export function parseExecFenceInfo(info = '') {
  const match = EXEC_FENCE_RE.exec(info.trim())
  if (!match) return null
  const rawLang = match[1].toLowerCase()
  const lang = rawLang === 'ts' || rawLang === 'typescript' ? 'ts' : 'js'
  const visibility = (match[2] || 'hide').toLowerCase()
  return { lang, visibility }
}

/**
 * Return true for a horizontal rule whose markup is `---`.
 * @param {{ type?: string, markup?: string }} token
 * @returns {boolean}
 */
export function isSlideRule(token) {
  return token.type === 'hr' && token.markup === '---'
}

/**
 * Return true for top-level tokens that carry no visible slide content:
 * whitespace, pure HTML comment(s), `<script setup>` blocks, or hidden executable fences.
 * @param {{ type?: string, content?: string, info?: string }} token
 * @returns {boolean}
 */
export function isNonContent(token) {
  if (token.type === 'fence' && parseExecFenceInfo(token.info)?.visibility === 'hide') {
    return true
  }
  if (token.type !== 'html_block') return false
  const content = token.content ?? ''
  return content.trim() === '' || PURE_HTML_COMMENT_RE.test(content) || SCRIPT_SETUP_RE.test(content)
}

/**
 * Return token indices of the first content token for each slide.
 * Top-level H1, H2, and `---` horizontal rules start slides while adjacent
 * rules, metadata comments, and headings collapse into a single slide start.
 * @param {Array<{ level: number, nesting: number, type: string, tag: string, markup: string, content?: string }>} tokens
 * @returns {number[]}
 */
export function slideStarts(tokens) {
  const starts = []
  let expectingStart = true

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i]
    if (token.level !== 0 || token.nesting === -1) continue

    if (isSlideRule(token)) {
      expectingStart = true
      continue
    }
    if (isNonContent(token)) continue

    if (expectingStart || (token.type === 'heading_open' && (token.tag === 'h1' || token.tag === 'h2'))) {
      starts.push(i)
      expectingStart = false
    }
  }

  return starts
}
