/** Place replies after their parents while preserving chronological sibling order. */
export function orderComments(comments) {
  const sorted = [...comments].sort((a, b) => a.id - b.id)
  const ids = new Set(sorted.map(comment => comment.id))
  const children = new Map()
  for (const comment of sorted) {
    const parentId = ids.has(comment.parent_id) ? comment.parent_id : null
    if (!children.has(parentId)) children.set(parentId, [])
    children.get(parentId).push(comment)
  }
  const ordered = []
  const pending = [...(children.get(null) || [])].reverse()
  while (pending.length) {
    const comment = pending.pop()
    ordered.push(comment)
    const replies = children.get(comment.id) || []
    for (let index = replies.length - 1; index >= 0; index--) pending.push(replies[index])
  }
  return ordered
}
