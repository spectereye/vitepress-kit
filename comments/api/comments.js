import { canAccessPage } from '../lib/private-access.mjs'

/** Return uncached JSON so newly posted comments appear immediately. */
function json(data, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } })
}

/** Accept page URL paths without query strings, fragments, or traversal. */
function pagePath(value) {
  if (typeof value !== 'string' || value.length > 1000 || !value.startsWith('/')) return null
  try {
    const decoded = decodeURIComponent(value)
    const url = new URL(value, 'https://comments.local')
    if (/[\\?#\s\u0000-\u001f]/.test(decoded) || decoded.startsWith('//') ||
        decoded.split('/').some(part => part === '.' || part === '..')) return null
    return url.pathname
  } catch {
    return null
  }
}

/** List comments or publish a verified guest comment and optional reply. */
export async function onRequest({ request, env }) {
  if (!['GET', 'POST'].includes(request.method)) return json({ error: 'Method not allowed.' }, 405)
  if (!env.COMMENTS_DB) return json({ error: 'Comments are not configured yet.' }, 503)
  const url = new URL(request.url)
  try {
    if (request.method === 'GET') {
      const page = pagePath(url.searchParams.get('page'))
      const after = Number(url.searchParams.get('after') || 0)
      if (!page || !Number.isSafeInteger(after) || after < 0) return json({ error: 'Invalid page or cursor.' }, 400)
      if (!canAccessPage(page, request.headers.get('X-Page-Token'), env.PRIVATE_PAGE_TOKEN)) {
        return json({ error: 'A valid private-page access token is required.' }, 403)
      }
      const { results } = await env.COMMENTS_DB.prepare(`
        SELECT c.id, c.parent_id, c.name, c.body, c.created_at, p.name AS parent_name
        FROM comments c LEFT JOIN comments p ON p.id = c.parent_id
        WHERE c.page = ? AND c.id > ? ORDER BY c.id LIMIT 51
      `).bind(page, after).all()
      return json({ comments: results.slice(0, 50), hasMore: results.length > 50 })
    }

    if (request.headers.get('Origin') !== url.origin) return json({ error: 'Invalid origin.' }, 403)
    if (!request.headers.get('Content-Type')?.startsWith('application/json')) return json({ error: 'JSON required.' }, 415)
    if (!env.TURNSTILE_SECRET_KEY) return json({ error: 'Comments are not configured yet.' }, 503)
    // Bound streamed bodies too; Content-Length is not always present or trustworthy.
    const reader = request.body?.getReader()
    if (!reader) return json({ error: 'Missing comment.' }, 400)
    const chunks = []
    let size = 0
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > 24000) {
        await reader.cancel()
        return json({ error: 'Comment is too large.' }, 413)
      }
      chunks.push(value)
    }
    let data
    try {
      data = JSON.parse(await new Blob(chunks).text())
    } catch {
      return json({ error: 'Invalid JSON.' }, 400)
    }
    const page = pagePath(data?.page)
    const name = typeof data?.name === 'string' ? data.name.trim() : ''
    const body = typeof data?.body === 'string' ? data.body.trim() : ''
    const parentId = data?.parentId ?? null
    if (!page || !name || name.length > 80 || !body || body.length > 4000 ||
        (parentId !== null && (!Number.isSafeInteger(parentId) || parentId < 1))) {
      return json({ error: 'Enter a name (up to 80 characters) and comment (up to 4000 characters).' }, 400)
    }
    if (!canAccessPage(page, request.headers.get('X-Page-Token'), env.PRIVATE_PAGE_TOKEN)) {
      return json({ error: 'A valid private-page access token is required.' }, 403)
    }
    if (typeof data.token !== 'string' || !data.token || data.token.length > 2048) {
      return json({ error: 'Complete the verification before posting.' }, 400)
    }
    const verification = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: env.TURNSTILE_SECRET_KEY, response: data.token,
        remoteip: request.headers.get('CF-Connecting-IP') || undefined }),
      signal: AbortSignal.timeout(10000),
    })
    if (!verification.ok) return json({ error: 'Verification is unavailable. Please try again.' }, 503)
    const result = await verification.json()
    // Test tokens have fixed metadata. Accept them only on loopback with the public test secret.
    const localTest = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) &&
      env.TURNSTILE_SECRET_KEY === '1x0000000000000000000000000000000AA'
    const validMetadata = localTest ||
      (result.hostname === url.hostname && result.action === 'comment')
    if (!result.success || !validMetadata) {
      return json({ error: 'Verification failed. Please try again.' }, 403)
    }
    if (parentId !== null) {
      const parent = await env.COMMENTS_DB.prepare('SELECT id FROM comments WHERE id = ? AND page = ?')
        .bind(parentId, page).first()
      if (!parent) return json({ error: 'The comment you are replying to no longer exists on this page.' }, 400)
    }
    const comment = await env.COMMENTS_DB.prepare(`
      INSERT INTO comments (page, parent_id, name, body) VALUES (?, ?, ?, ?)
      RETURNING id, parent_id, name, body, created_at
    `).bind(page, parentId, name, body).first()
    return json({ comment }, 201)
  } catch {
    return json({ error: 'Comments are temporarily unavailable. Please try again.' }, 503)
  }
}
