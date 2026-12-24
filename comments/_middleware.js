// this file will run by cloudflare worker as backend

import { canAccessPage } from './lib/private-access.mjs'

/** Require the shared access token before serving a private page. */
async function handleRequest(context) {
  const url = new URL(context.request.url)
  const token = url.searchParams.get('token')
  if (!canAccessPage(url.pathname, token, context.env?.PRIVATE_PAGE_TOKEN)) {
    return new Response('Error 404: Page Not Found', {
      status: 404,
    })
  }

  // Continue with the request if validation passes
  const response = await context.next()

  return response
}

export const onRequest = handleRequest
