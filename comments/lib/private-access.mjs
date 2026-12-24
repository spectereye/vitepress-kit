/** Identify private page paths, including percent-encoded names. */
export function isPrivatePath(path) {
  const decoded = decodeURIComponent(path)
  return decoded === '/private' || decoded.startsWith('/private/')
}

/** Share private-page authorization between middleware and the comments API. */
export function canAccessPage(path, token, expected) {
  try {
    return !isPrivatePath(path) || (!!expected && token === expected)
  } catch {
    return false
  }
}
