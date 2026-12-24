/** Add explicit `>` colspan and `^` rowspan markers to Markdown tables. */
export default function markdownTableSpans(md) {
  // Run after VitePress's attribute plugin, which also processes span attributes.
  md.core.ruler.push('table_spans', state => {
    const removed = new Set()
    let previous = []
    let row = []
    let inTableSection = false

    for (let index = 0; index < state.tokens.length; index++) {
      const token = state.tokens[index]
      if (token.type === 'thead_open' || token.type === 'tbody_open') {
        inTableSection = true
        previous = []
      } else if (token.type === 'thead_close' || token.type === 'tbody_close') {
        inTableSection = false
        previous = []
      } else if (inTableSection && token.type === 'tr_open') {
        row = []
      } else if (inTableSection && (token.type === 'td_open' || token.type === 'th_open')) {
        row.push({
          token,
          content: state.tokens[index + 1].content.trim(),
          indices: [index, index + 1, index + 2],
          column: row.length,
          width: 1,
          height: 1,
        })
      } else if (inTableSection && token.type === 'tr_close') {
        previous = mergeRow(row, previous, removed)
      }
    }
    state.tokens = state.tokens.filter((token, index) => !removed.has(index))
  })
}

/** Merge a row while retaining logical column positions for vertical spans. */
function mergeRow(row, previous, removed) {
  const cells = []
  for (let column = 0; column < row.length; column++) {
    const start = column
    while (column < row.length - 1 && row[column].content === '>') column++
    const cell = row[column]
    // A trailing marker has no destination; preserve the entire invalid run.
    if (cell.content === '>') {
      cells.push(...row.slice(start))
      break
    }
    cell.column = start
    cell.width = column - start + 1
    for (let marker = start; marker < column; marker++) {
      row[marker].indices.forEach(index => removed.add(index))
    }
    if (cell.width > 1) cell.token.attrSet('colspan', String(cell.width))
    cells.push(cell)
  }

  const slots = []
  for (const cell of cells) {
    for (let offset = 0; offset < cell.width; offset++) slots[cell.column + offset] = cell
  }

  for (const cell of cells) {
    const above = previous[cell.column]
    if (cell.content !== '^' || !above || above.column !== cell.column) continue
    const end = above.column + above.width
    const markers = new Set(slots.slice(above.column, end))
    // Only complete rectangles may extend a colspan into the next row.
    if (end > slots.length || [...markers].some(marker =>
      marker.content !== '^' || marker.column + marker.width > end
    )) continue

    above.height++
    above.token.attrSet('rowspan', String(above.height))
    for (const marker of markers) marker.indices.forEach(index => removed.add(index))
    for (let column = above.column; column < end; column++) slots[column] = above
  }
  return slots
}
