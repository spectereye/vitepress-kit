import { parseExecFenceInfo } from './boundaries.mjs'

const SCRIPT_SETUP_BLOCK_RE = /^\s*<script\b([^>]*\bsetup(?=[\s=/>])[^>]*)>([\s\S]*?)<\/script>\s*$/i
const SCRIPT_LANG_TS_RE = /\blang\s*=\s*['"]ts['"]/i

const AUTO_IMPORT_GROUPS = [
  ['vue', ['reactive', 'ref', 'computed', 'watch']],
  ['vitepress-kit/common/defineCalc.mjs', ['defineCalc']],
  ['vitepress-kit/common/paramValidation.mjs', ['withParamValidation']],
  ['vitepress-kit/common/parseMdDb.mjs', ['parseMdDb']],
  ['mathjs', ['round', 'evaluate']],
]

/**
 * Strip comments and string literals lightly so auto-import detection avoids false positives.
 * @param {string} source
 * @returns {string}
 */
function stripStringsAndComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:\\])\/\/[^\n]*/g, '$1 ')
    .replace(/`(?:\\[\s\S]|[^`\\])*`/g, '``')
    .replace(/'(?:\\[\s\S]|[^'\\])*'/g, "''")
    .replace(/"(?:\\[\s\S]|[^"\\])*"/g, '""')
}

/**
 * Collect identifiers bound by a single ES `import` statement.
 * @param {string} statement
 * @param {Set<string>} target
 */
function collectImportedNames(statement, target) {
  const sideEffectOnly = /^import\s+['"][^'"]+['"]\s*;?$/.test(statement.trim())
  if (sideEffectOnly) return
  const fromMatch = statement.match(/^import\s+([\s\S]+?)\s+from\s+['"][^'"]+['"]\s*;?$/)
  if (!fromMatch) return
  const clause = fromMatch[1].replace(/\btype\s+/g, '').trim()

  const namedMatch = clause.match(/\{([\s\S]*?)\}/)
  if (namedMatch) {
    for (const part of namedMatch[1].split(',')) {
      const cleaned = part.trim()
      if (!cleaned) continue
      const alias = cleaned.match(/\bas\s+([A-Za-z_$][\w$]*)$/)
      const name = alias ? alias[1] : cleaned
      if (/^[A-Za-z_$][\w$]*$/.test(name)) target.add(name)
    }
  }

  const withoutNamed = clause.replace(/\{[\s\S]*?\}/, '').replace(/,/g, ' ').trim()
  const nsMatch = withoutNamed.match(/\*\s+as\s+([A-Za-z_$][\w$]*)/)
  if (nsMatch) {
    target.add(nsMatch[1])
  } else if (withoutNamed) {
    for (const token of withoutNamed.split(/\s+/)) {
      if (/^[A-Za-z_$][\w$]*$/.test(token)) target.add(token)
    }
  }
}

/**
 * Collect top-level variable, function, and class names declared inside a script body.
 * @param {string} body
 * @param {Set<string>} target
 */
function collectDeclaredNames(body, target) {
  const cleaned = stripStringsAndComments(body)
  const declRe = /(?:^|[;\n])\s*(?:export\s+)?(?:const|let|var|async\s+function|function\*?|class)\s+([A-Za-z_$][\w$]*)/g
  let match
  while ((match = declRe.exec(cleaned)) !== null) {
    target.add(match[1])
  }
  const destructureRe = /(?:^|[;\n])\s*(?:export\s+)?(?:const|let|var)\s*[\[{]([^\]}]+)[\]}]\s*=/g
  while ((match = destructureRe.exec(cleaned)) !== null) {
    for (const part of match[1].split(',')) {
      const cleanedPart = part.split('=')[0].replace(/^\.\.\./, '').trim()
      if (!cleanedPart) continue
      const colonIdx = cleanedPart.indexOf(':')
      const name = (colonIdx >= 0 ? cleanedPart.slice(colonIdx + 1) : cleanedPart).trim()
      if (/^[A-Za-z_$][\w$]*$/.test(name)) target.add(name)
    }
  }
}

/**
 * Split a JS/TS block into top-level `import` statements and remaining body lines.
 * Handles CRLF, single-line imports, multi-line named imports, and side-effect imports.
 * @param {string} raw
 * @returns {{ imports: string[], body: string }}
 */
function splitImportsAndBody(raw) {
  const lines = raw.replace(/\r\n?/g, '\n').split('\n')
  const imports = []
  const bodyLines = []

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = line.trim()
    if (/^import(?:\s|\{|'|")/.test(trimmed)) {
      let statement = trimmed
      const isCompleteSingle =
        /^import\s+['"][^'"]+['"]\s*;?$/.test(statement) ||
        /\bfrom\s+['"][^'"]+['"]\s*;?$/.test(statement)

      if (!isCompleteSingle) {
        while (i + 1 < lines.length) {
          i++
          statement += '\n' + lines[i]
          if (/\bfrom\s+['"][^'"]+['"]\s*;?\s*$/.test(lines[i])) break
        }
      }
      imports.push(statement.trim())
    } else {
      bodyLines.push(line)
    }
  }

  return {
    imports,
    body: bodyLines.join('\n').trim(),
  }
}

/**
 * Build smart auto-import statements for helpers referenced in `body` but not already bound.
 * @param {string} body
 * @param {Set<string>} existingBindings
 * @returns {string[]}
 */
function buildAutoImports(body, existingBindings) {
  const scanText = stripStringsAndComments(body)
  const autoImports = []
  for (const [source, names] of AUTO_IMPORT_GROUPS) {
    const needed = names.filter(name => {
      if (existingBindings.has(name)) return false
      return new RegExp(`(?<![.\\w$])${name}\\b`).test(scanText)
    })
    if (needed.length) {
      autoImports.push(`import { ${needed.join(', ')} } from '${source}'`)
    }
  }
  return autoImports
}

/**
 * Markdown-it core plugin that executes top-level `js exec`, `js calc`, `ts exec`, and `ts calc`
 * fenced code blocks by merging them into a single Vue `<script setup>` block.
 * Run this plugin before `article` so hidden blocks do not interfere with slide boundaries.
 * @param {import('markdown-it')} md
 */
export default function codeExec(md) {
  md.core.ruler.push('code-exec', state => {
    const hasExecFence = state.tokens.some(
      token => token.level === 0 && token.type === 'fence' && parseExecFenceInfo(token.info)
    )
    if (!hasExecFence) return

    const { searchIndex } = state.env || {}
    const htmlToken = content => Object.assign(new state.Token('html_block', '', 0), { content })
    const result = []
    const hoistedImports = []
    const seenImports = new Set()
    const bodies = []
    const boundNames = new Set()
    let useTs = false

    const addImport = stmt => {
      const normalized = stmt
        .replace(/\s+/g, ' ')
        .replace(/,\s*}/g, ' }')
        .replace(/\{\s*/g, '{ ')
        .replace(/\s*\}/g, ' }')
        .replace(/;$/, '')
        .trim()
      if (seenImports.has(normalized)) return
      seenImports.add(normalized)
      hoistedImports.push(stmt)
      collectImportedNames(stmt, boundNames)
    }

    for (const token of state.tokens) {
      if (token.level === 0 && token.type === 'fence') {
        const parsed = parseExecFenceInfo(token.info)
        if (parsed) {
          if (!searchIndex) {
            if (parsed.lang === 'ts') useTs = true
            const { imports, body } = splitImportsAndBody(token.content || '')
            imports.forEach(addImport)
            if (body) bodies.push(body)
          }
          if (parsed.visibility === 'show') {
            token.info = parsed.lang
            result.push(token)
          } else if (parsed.visibility === 'fold') {
            token.info = parsed.lang
            result.push(htmlToken('<ContentToggle show-text="Code" hide-text="Code">\n'))
            result.push(token)
            result.push(htmlToken('\n</ContentToggle>\n'))
          }
          continue
        }
      }

      if (!searchIndex && token.level === 0 && token.type === 'html_block') {
        const match = SCRIPT_SETUP_BLOCK_RE.exec(token.content || '')
        if (match) {
          const [, attrs, inner] = match
          if (SCRIPT_LANG_TS_RE.test(attrs)) useTs = true
          const { imports, body } = splitImportsAndBody(inner)
          imports.forEach(addImport)
          if (body) bodies.push(body)
          continue
        }
      }

      result.push(token)
    }

    if (!searchIndex) {
      const combinedBody = bodies.join('\n\n')
      collectDeclaredNames(combinedBody, boundNames)
      const autoImports = buildAutoImports(combinedBody, boundNames)
      const scriptLines = [...autoImports, ...hoistedImports]
      if (scriptLines.length && combinedBody) scriptLines.push('')
      if (combinedBody) scriptLines.push(combinedBody)
      if (scriptLines.length) {
        const openTag = useTs ? '<script setup lang="ts">' : '<script setup>'
        result.push(htmlToken(`\n${openTag}\n${scriptLines.join('\n')}\n</script>\n`))
      }
    }

    state.tokens = result
  })
}
