import { cpSync, existsSync, readFileSync, rmSync, statSync } from 'node:fs'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const DEFAULT_PRESENT_DIR = fileURLToPath(new URL('../dist/present', import.meta.url))
const PRESENT_PREFIX = '/_present'

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
}

/** Resolve a `/_present/...` request safely inside `presentDir`. */
export function resolvePresentAsset(rawUrl, presentDir = DEFAULT_PRESENT_DIR) {
  const queryIdx = rawUrl.indexOf('?')
  const hashIdx = rawUrl.indexOf('#')
  const cutIdx = [queryIdx, hashIdx].filter(i => i >= 0).sort((a, b) => a - b)[0]
  const rawPath = cutIdx >= 0 ? rawUrl.slice(0, cutIdx) : rawUrl
  const search = queryIdx >= 0 ? rawUrl.slice(queryIdx, hashIdx >= 0 ? hashIdx : undefined) : ''

  if (rawPath === PRESENT_PREFIX) {
    return { redirect: `${PRESENT_PREFIX}/${search}` }
  }
  if (!rawPath.startsWith(`${PRESENT_PREFIX}/`)) {
    return null
  }

  let decoded
  try {
    decoded = decodeURIComponent(rawPath.slice(PRESENT_PREFIX.length + 1))
  } catch {
    return { status: 400 }
  }
  if (decoded.includes('\0') || decoded.includes('\\')) {
    return { status: 403 }
  }

  const rel = !decoded || decoded.endsWith('/') ? `${decoded}index.html` : decoded
  const base = resolve(presentDir)
  const target = resolve(base, rel)
  if (!target.startsWith(base + sep)) {
    return { status: 403 }
  }
  if (!existsSync(target) || !statSync(target).isFile()) {
    return { status: 404 }
  }
  return { filePath: target, contentType: MIME_TYPES[extname(target).toLowerCase()] || 'application/octet-stream' }
}

/** Serve the prebuilt presentation viewer at `/_present/` during Vite dev/preview. */
export function presentServePlugin(presentDir = DEFAULT_PRESENT_DIR) {
  const middleware = (req, res, next) => {
    const resolved = resolvePresentAsset(req.url || '/', presentDir)
    if (!resolved) return next()
    if (resolved.redirect) {
      res.statusCode = 302
      res.setHeader('Location', resolved.redirect)
      res.end()
      return
    }
    if (resolved.status) {
      res.statusCode = resolved.status
      res.end()
      return
    }
    res.statusCode = 200
    res.setHeader('Content-Type', resolved.contentType)
    res.end(readFileSync(resolved.filePath))
  }

  return {
    name: 'vitepress-kit-present',
    configureServer(server) {
      server.middlewares.use(middleware)
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware)
    },
  }
}

/** Copy the prebuilt presentation viewer into `<outDir>/_present`. */
export function copyPresentDist(outDir, presentDir = DEFAULT_PRESENT_DIR) {
  const source = resolve(presentDir)
  if (!existsSync(source) || !existsSync(resolve(source, 'index.html'))) {
    throw new Error(`Prebuilt presentation viewer not found at ${source}. Run "yarn build:present" in vitepress-kit.`)
  }
  const resolvedOut = resolve(outDir)
  const target = resolve(resolvedOut, '_present')
  if (!target.startsWith(resolvedOut + sep)) {
    throw new Error(`Unsafe presentation output path: ${target}`)
  }
  if (existsSync(target)) {
    rmSync(target, { recursive: true, force: true })
  }
  cpSync(source, target, { recursive: true })
  return target
}
