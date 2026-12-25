# vitepress-kit

Reusable VitePress template package extracted for standalone multi-site repos and Cloudflare Pages deployments (no monorepo or symlinks required).

## What's included

- **Config (`vitepress-kit/config`)**: shared VitePress config with `vitepress-sidebar`, KaTeX, task lists, internal links, table row/col spans (`^` / `>`), local search filtering, executable JS/TS calculation blocks (`codeExec`), article slide boundaries, SSR/optimizeDeps wiring, and automatic `/_present/` viewer serving & bundling.
- **Theme (`vitepress-kit/theme`)**: default theme extension with Element Plus, Tailwind, A4 native print CSS, presentation CSS, global components (`Inp`, `PrintButton`, `ContentToggle`, `DynamicTOC`, `Comment`, `MeshProbe`, `DeckControls`), and `beforeprint` metadata hooks.
- **Components & helpers (`vitepress-kit/common/*`)**: reusable Vue components plus `defineCalc.mjs`, `commentThreads.mjs`, `paramValidation.mjs`, and `parseMdDb.mjs`.
- **Cloudflare Pages comments (`vitepress-kit/comments/*`)**: Pages middleware, D1 comments API handler with Turnstile verification, private-page access helper, and `0001_comments.sql` migration.
- **Prebuilt presentation viewer (`dist/present/`)**: Slidev-powered article viewer served at `/_present/` during dev/preview and copied into `<outDir>/_present` on build. Consuming sites do **not** install Slidev.
- **Local comments build helper (`vitepress-kit-comments-build`)**: cross-platform Node CLI wrapping `yarn docs:build` with Cloudflare's public Turnstile test site key.

## Usage in a VitePress site

Install from GitHub tag (or npm / local tarball):

```powershell
yarn add --dev vitepress@1.6.4 vue@3.5.26 vite@5.4.21 @vue/compiler-sfc@3.5.26 github:spectereye/vitepress-kit#v0.1.1
```

`docs/.vitepress/config.mjs`:

```js
import { defineConfig } from 'vitepress'
import sharedConfig from 'vitepress-kit/config'

export default defineConfig({
  extends: sharedConfig,
  title: 'My Site',
  description: 'My description.',
})
```

`docs/.vitepress/theme/index.js`:

```js
import theme from 'vitepress-kit/theme'
import '../paged_diff.css'

export default theme
```

If the site has a reactive store, place it at `stores/allStore.js` (exporting `allStore`). Otherwise an empty default store is used automatically.

## Single-file executable calculations

You can keep engineering formulas, validation, inputs, and prose in a single `.md` file without creating `stores/*.js`. Top-level ` ```js exec `, ` ```js calc `, ` ```ts exec `, and ` ```ts calc ` fences are merged into one Vue `<script setup>` block (with imports hoisted and deduplicated):

````markdown
# Beam Bending Check

```js exec
const $ = defineCalc({
  F: 1000,
  L: 2000,
  W: 50000,
  get M() { return (this.F * this.L) / 4 },
  get sigma() { return round(this.M / this.W, 2) },
}, {
  F: { min: 0 },
  L: { exclusiveMin: 0 },
  W: { exclusiveMin: 0 },
})
```

| | |
| --- | --- |
| $F$ = <inp v="F" /> N | Applied load |
| $L$ = <inp v="L" /> mm | Span length |
| $M$ = {{ $.M }} N·mm | Max bending moment |
| $\sigma$ = {{ $.sigma }} MPa | Max bending stress |
````

- Modifiers: hidden by default (`hide`); add `show` to render the code block, or `fold` to wrap it in a collapsible no-print `<ContentToggle>`.
- Smart auto-imports (only injected when referenced and not already bound): `reactive`, `ref`, `computed`, `watch` (`vue`); `defineCalc` (`vitepress-kit/common/defineCalc.mjs`); `withParamValidation` (`vitepress-kit/common/paramValidation.mjs`); `parseMdDb` (`vitepress-kit/common/parseMdDb.mjs`); `round`, `evaluate` (`mathjs`).
- `<inp v="..." />` resolves `props.store` → injected `defineCalc()` store → site-wide `allStore` (`$g`). Page-local stores namespace `localStorage` keys by pathname (`vpk:<pathname>:<v>`).

## VS Code preview extension

The companion VS Code extension lives in the sibling repository `vitepress-kit-vscode` (`https://github.com/spectereye/vitepress-kit-vscode`). It previews both VitePress sites and standalone `.md` files side-by-side with full styling, single-file `js exec` calculations, H1 Printer (browser A4 PDF with synced `<inp>` values), and H1 Slidev Presenter.

Optional Cloudflare Pages comments (keep `migrations/0001_comments.sql` local to each site):

- `functions/_middleware.js`: `export { onRequest } from 'vitepress-kit/comments/_middleware.js'`
- `functions/api/comments.js`: `export { onRequest } from 'vitepress-kit/comments/api/comments.js'`
- `functions/lib/private-access.mjs`: `export { canAccessPage, isPrivatePath } from 'vitepress-kit/comments/lib/private-access.mjs'`

Use `createSharedConfig({ sidebarOptions, socialLinks })` from `vitepress-kit/config` if you need custom sidebar or social link defaults.

Add a `.node-version` file containing `22` at the site root so Cloudflare Pages builds with Node.js 22 (required by transitive `@vueuse/core@15`).

## Rebuilding the prebuilt presentation viewer

Only needed when modifying files under `slides/`:

```powershell
$env:PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD = '1'
yarn --cwd slides install --frozen-lockfile
Remove-Item Env:PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD
yarn build:present
```

Commit the updated `dist/present/` directory so consuming sites receive it without installing Slidev.

## Development & verification

```powershell
yarn install
yarn test
yarn pack:local
```

## Publishing `v0.1.1` and switching sites from local tarball to GitHub

1. Create a public GitHub repository `https://github.com/spectereye/vitepress-kit`.
2. Push this repository and tag:

   ```powershell
   git remote add origin https://github.com/spectereye/vitepress-kit.git
   git push -u origin master
   git push origin v0.1.1
   ```

3. Run the helper script to switch `blog`, `calc`, `tool`, and `alfa` to `github:spectereye/vitepress-kit#v0.1.1`, reinstall, test, and build:

   ```powershell
   .\scripts\switch-sites-to-github.ps1 -Tag v0.1.1
   ```

## License

MIT
