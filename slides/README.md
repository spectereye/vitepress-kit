# Slidev Publishing CLI

All Markdown H1s have a presentation icon. Set a deck URL for a standalone production deck with custom Slidev layouts. Other articles and development pages use the shared Slidev viewer.

## Source convention

Add `deck: /decks/<slug>/` to a Markdown file's frontmatter under `<site>/docs`:

```markdown
---
title: Mesh review
deck: /decks/mesh-review/
outline: true
slidev:
  theme: default
  drawings:
    enabled: true
---

# Mesh review

<MeshProbe />

---

<!-- @slide layout: center -->

## Comparison
```

- `title` is shared with VitePress; nested `slidev:` keys are promoted to Slidev headmatter.
- VitePress-only keys (`deck`, `outline`, `date`, `sidebar`, etc.) are omitted from generated Slidev headmatter.
- Top-level H1, H2 and `---` rules start slides. Adjacent rule and heading boundaries count once. `***`, tables, code fences, math, and regular HTML comments are preserved.
- `<!-- @slide ... -->` comments at slide boundaries become per-slide YAML frontmatter.
- Top-level `outline: true` copies `slides/slide-top.vue` into the staged entry for the persistent chapter outline.
- `common/MeshProbe.vue` is copied into `<entry>/components/MeshProbe.vue` for Slidev auto-registration.

## Commands

Run from a site directory (for example `sites/blog`):

```powershell
node ../../slides/publish.mjs build [slug]
node ../../slides/publish.mjs dev [slug]
node ../../slides/publish.mjs export [slug]
```

Root/site shortcuts:

- `yarn build:blog` — builds VitePress, then opted-in decks into `sites/blog/docs/.vitepress/dist/decks/<slug>/`
- `yarn slides:dev [slug]` — starts Slidev dev server with live re-sync
- `yarn slides:export [slug]` — exports PDF(s) to `slides/.slidev/exports/<site>/`
- `yarn test:slides` — runs `node --test slides/*.test.mjs`

After `yarn build:calc`, run `node --test slides/navigation.smoke.mjs` from the repository root to check TOC navigation and toolbar visibility in Chrome.

## Paths and validation

- Scans public `<site>/docs/**/*.md`, skipping symbolic links, hidden entries, `private/`, `public/`, `node_modules/`, and `dist/`.
- Validates all `/decks/<slug>/` URLs (lowercase alphanumeric + hyphens) and rejects duplicate slugs before writing.
- Stages temporary entries and mirrored non-`.md` assets under `slides/.slidev/<site>/<slug>/` (gitignored).
- `build` requires VitePress `docs/.vitepress/dist` to exist first and only replaces `dist/decks/<slug>/`.
