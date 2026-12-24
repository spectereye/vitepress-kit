import { isSlideRule, slideStarts } from './boundaries.mjs'

/** Mark the same sections that Slidev uses, without changing ordinary article rules. */
export default function article(md) {
  md.core.ruler.push('deck-article', state => {
    const { frontmatter, searchIndex } = state.env
    if (frontmatter?.deck) {
      if (frontmatter.outline === true) delete frontmatter.outline
      if (!/^\/decks\/[a-z0-9]+(?:-[a-z0-9]+)*\/$/.test(frontmatter.deck))
        throw new Error('Invalid deck URL')
    }
    const starts = slideStarts(state.tokens)
    const result = []
    let slide = 0
    const html = content => Object.assign(new state.Token('html_block', '', 0), { content })
    for (const [i, token] of state.tokens.entries()) {
      if (!searchIndex && i === starts[slide]) {
        if (slide) result.push(html('</section>\n'))
        slide++
        result.push(html('<section class="article-slide" data-slide="' + slide + '">\n'))
      }
      if (token.type === 'html_block' && /^\s*<!--\s*@slide\b[^]*?-->\s*$/.test(token.content)) continue
      if (token.level === 0 && isSlideRule(token)) {
        if (frontmatter?.deck) continue
        token.attrJoin('class', 'slide-rule')
      }
      if (!searchIndex && token.type === 'heading_close' && token.tag === 'h1' && token.level === 0)
        result.push(html('<DeckControls :slide="' + slide + '" :total="' + starts.length + '" />'))
      result.push(token)
    }
    if (slide) result.push(html('</section>\n'))
    state.tokens = result
  })
}
