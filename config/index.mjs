import { existsSync, realpathSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitepress'
import { generateSidebar } from 'vitepress-sidebar'
import taskLists from 'markdown-it-task-lists'
import markdownItInternalLink from 'markdown-it-internal-link'
import markdownItKatex from 'markdown-it-katex'
import article from './article.mjs'
import codeExec from './codeExec.mjs'
import markdownTableSpans from './markdownTableSpans.mjs'
import { copyPresentDist, presentServePlugin } from './presentPlugin.mjs'

const kitRoot = fileURLToPath(new URL('..', import.meta.url))
const emptyStorePath = fileURLToPath(new URL('./emptyStore.mjs', import.meta.url))

// https://vitepress-sidebar.cdget.com/guide/getting-started
const defaultSidebarOptions = {
  documentRootPath: '/docs',
  hyphenToSpace: false,
  underscoreToSpace: true,
  sortMenusByFrontmatterDate: true,
  excludePattern: ['README.md', 'understanding.md', 'private/'],
}

// https://github.com/vuejs/vitepress/issues/529
const customElements = [
  'math',
  'maction',
  'maligngroup',
  'malignmark',
  'menclose',
  'merror',
  'mfenced',
  'mfrac',
  'mi',
  'mlongdiv',
  'mmultiscripts',
  'mn',
  'mo',
  'mover',
  'mpadded',
  'mphantom',
  'mroot',
  'mrow',
  'ms',
  'mscarries',
  'mscarry',
  'mscarries',
  'msgroup',
  'mstack',
  'mlongdiv',
  'msline',
  'mstack',
  'mspace',
  'msqrt',
  'msrow',
  'mstack',
  'mstack',
  'mstyle',
  'msub',
  'msup',
  'msubsup',
  'mtable',
  'mtd',
  'mtext',
  'mtr',
  'munder',
  'munderover',
  'semantics',
  'mprescripts',
  'none',
  'annotation',
  'annotation-xml',
]

/** Create a shared VitePress configuration with theme, print, search, and viewer defaults. */
export function createSharedConfig(options = {}) {
  const sidebarOptions = { ...defaultSidebarOptions, ...options.sidebarOptions }
  const localStorePath = resolve('stores/allStore.js')
  const storePath = existsSync(localStorePath) ? localStorePath : emptyStorePath

  return defineConfig({
    title: options.title ?? 'VitePress Site',
    description: options.description ?? '',

    srcExclude: ['understanding.md', '**/.slidev/**'],
    themeConfig: {
      comments: {
        // Public Turnstile site key; keep the secret key in Cloudflare Pages secrets.
        turnstileSiteKey: process.env.TURNSTILE_SITE_KEY || '',
      },
      nav: [
        { text: 'Home', link: '/' },
        {
          type: 'component',
          component: 'PrintButton',
        },
        {
          type: 'component',
          component: 'PresentButton',
        },
      ],
      sidebar: options.sidebar === false ? [] : generateSidebar(sidebarOptions),
      search: {
        provider: 'local',
        options: {
          /** Render searchable content without page-only print controls. */
          _render(src, env, md) {
            const searchEnv = { ...env, searchIndex: true }
            const html = md.render(src, searchEnv)
            if (searchEnv.frontmatter?.search === false) return ''
            if (env.relativePath.startsWith('private/')) return ''
            return html
          },
        },
      },
      socialLinks: options.socialLinks ?? [],
    },

    markdown: {
      breaks: true,
      lineNumbers: true,
      math: false, // builtin mathjax is not working with options
      toc: { pattern: /^(?:\[\[toc\]\]|\[toc\])$/i },

      config: md => {
        md.use(taskLists)
        md.use(markdownItInternalLink)
        md.use(markdownItKatex)
        md.use(markdownTableSpans)
        md.use(codeExec)
        md.use(article)

        const originalHeadingOpen = md.renderer.rules.heading_open

        /** Preserve heading anchors while styling page titles for printing. */
        md.renderer.rules.heading_open = (tokens, idx, options, env, self) => {
          const token = tokens[idx]
          if (token.tag === 'h1') {
            token.attrJoin('class', 'print-heading')
          }
          return originalHeadingOpen
            ? originalHeadingOpen(tokens, idx, options, env, self)
            : self.renderToken(tokens, idx, options)
        }
      },
    },

    vue: {
      template: {
        compilerOptions: {
          isCustomElement: tag => customElements.includes(tag),
        },
      },
    },

    vite: {
      resolve: {
        alias: [
          { find: '@site-store', replacement: storePath },
          { find: /^vitepress-kit\/(.*)$/, replacement: `${kitRoot.replaceAll('\\', '/')}/$1` },
        ],
        dedupe: ['vue'],
      },
      optimizeDeps: {
        exclude: ['vitepress-kit'],
        include: ['element-plus', 'lodash-es', 'mathjs'],
      },
      ssr: {
        noExternal: ['vitepress-kit', 'element-plus'],
      },
      plugins: [
        presentServePlugin(),
        {
          name: 'vitepress-kit-fs',
          /** Allow site assets, the installed kit package, and a junctioned node_modules target without granting ancestor directories. */
          configResolved(config) {
            const allow = ['docs', 'stores', 'src', 'assets', 'node_modules', kitRoot]
              .map(p => resolve(p).replaceAll('\\', '/'))
            const nm = resolve('node_modules')
            if (existsSync(nm)) {
              const realNm = realpathSync(nm).replaceAll('\\', '/')
              if (!allow.includes(realNm)) allow.push(realNm)
            }
            const extra = [
              ...(options.fsAllow ?? []),
              ...(Array.isArray(config.server.fs.allow) ? config.server.fs.allow : []),
            ].map(p => resolve(p).replaceAll('\\', '/'))
            config.server.fs.allow = [...new Set([...allow, ...extra])]
          },
        },
      ],
    },

    /** Bundle the prebuilt presentation viewer into the built site output. */
    buildEnd(siteConfig) {
      copyPresentDist(siteConfig.outDir)
    },

    head: [
      ['link', { rel: 'icon', href: '/favicon.ico' }],
    ],
  })
}

export default existsSync(resolve('docs')) ? createSharedConfig() : createSharedConfig({ sidebar: false })
