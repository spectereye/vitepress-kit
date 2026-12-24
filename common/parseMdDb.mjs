/**
 * Read the first pipe-delimited table under a named level-two Markdown heading.
 * The first column groups records; remaining headers name fields, with `@`
 * separating nested keys. Decimal cells become numbers; other cells stay strings.
 * Tables require outer pipes and nonempty cells. Escaped pipes are supported.
 */
export function parseMdDb(markdown, sectionName) {
  const lines = markdown.split(/\r?\n/).map(line => line.trim())
  const start = lines.findIndex(line => line.match(/^##\s+(.+?)\s*#*$/)?.[1] === sectionName)
  if (start === -1) throw new Error(`Markdown database: missing section ${sectionName}.`)
  const section = lines.slice(start + 1)
  const end = section.findIndex(line => /^#{1,2}\s/.test(line))
  if (end !== -1) section.length = end
  const tableStart = section.findIndex(line => line.startsWith('|'))
  const table = []
  for (let index = tableStart; index >= 0 && index < section.length && section[index].startsWith('|'); index++) {
    table.push(section[index])
  }
  if (table.length < 3 || table.some(line => !line.endsWith('|'))) {
    throw new Error(`Markdown database: missing or incomplete table in ${sectionName}.`)
  }

  const rows = table.map(line => line.slice(1, -1).split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, '|')))
  const [headers, separator, ...records] = rows
  const paths = headers.slice(1).map(header => header.split('@'))
  if (headers.length < 2 || headers.some(header => !header) ||
      new Set(headers).size !== headers.length || paths.some(path => path.some(key => !key)) ||
      separator.length !== headers.length || !separator.every(cell => /^:?-{3,}:?$/.test(cell))) {
    throw new Error(`Markdown database: invalid table headers in ${sectionName}.`)
  }
  for (const header of headers.slice(1)) {
    if (headers.slice(1).some(other => other.startsWith(`${header}@`))) {
      throw new Error(`Markdown database: conflicting field ${header} in ${sectionName}.`)
    }
  }

  const groups = new Map()
  for (const cells of records) {
    if (cells.length !== headers.length || cells.some(cell => !cell)) {
      throw new Error(`Markdown database: incomplete row in ${sectionName}.`)
    }
    const record = {}
    for (const [index, path] of paths.entries()) {
      const text = cells[index + 1]
      const numeric = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text)
      const value = numeric ? Number(text) : text
      if (numeric && !Number.isFinite(value)) throw new Error(`Markdown database: nonfinite number in ${sectionName}.`)
      let target = record
      for (const key of path.slice(0, -1)) {
        if (!Object.hasOwn(target, key)) {
          Object.defineProperty(target, key, { value: {}, enumerable: true })
        }
        target = target[key]
      }
      Object.defineProperty(target, path.at(-1), { value, enumerable: true, writable: true, configurable: true })
    }
    if (!groups.has(cells[0])) groups.set(cells[0], [])
    groups.get(cells[0]).push(record)
  }
  return Object.fromEntries(groups)
}
