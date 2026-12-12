// Resolve only the English stat templates provided with the player's planner version.
interface Line {
  string: string
  condition?: { min?: number; max?: number }[]
  format?: string[]
  index_handlers?: string[][]
}
interface Translation {
  ids: string[]
  English: Line[]
  hidden?: boolean
}
function convert(value: number, operations: string[] = []) {
  let n = value
  for (const op of operations) {
    if (op === 'negate') n = -n
    else if (op === 'add_one') n++
    else if (op.startsWith('divide_by_ten_')) n /= 10
    else if (op.startsWith('divide_by_one_hundred')) n /= 100
    else if (op.startsWith('milliseconds_to_seconds')) n /= 1000
    else if (op.startsWith('per_minute_to_per_second')) n /= 60
    else return
    const digits = op.match(/_(\d)dp/)
    if (digits) n = Number(n.toFixed(Number(digits[1])))
  }
  return Number(n.toFixed(4))
}
export function passiveStats(translations: unknown) {
  const byId = new Map<string, Translation[]>()
  if (Array.isArray(translations)) {
    for (const name of ['passive_skill', 'global']) {
      const rows = translations.find((x) => x?.name === name)?.data
      if (!Array.isArray(rows)) continue
      for (const row of rows as Translation[]) {
        if (!row || !Array.isArray(row.ids) || !Array.isArray(row.English)) continue
        for (const id of row.ids) {
          const list = byId.get(id) ?? []
          list.push(row)
          byId.set(id, list)
        }
      }
    }
  }
  return (stats: Record<string, unknown>): string[] => {
    const output: string[] = []
    const used = new Set<string>()
    for (const [id, val] of Object.entries(stats)) {
      if (used.has(id) || typeof val !== 'number') continue
      for (const row of byId.get(id) ?? []) {
        if (row.ids.some((k) => used.has(k))) continue
        const values = row.ids.map((k) => (typeof stats[k] === 'number' ? (stats[k] as number) : 0))
        const line = row.English.find(
          (l) =>
            typeof l?.string === 'string' &&
            (!l.condition ||
              (Array.isArray(l.condition) &&
                l.condition.every(
                  (c, i) => values[i] >= (c?.min ?? -Infinity) && values[i] <= (c?.max ?? Infinity)
                )))
        )
        if (!line) continue
        let valid = true
        const result = line.string
          .replace(/\{(\d+)\}/g, (_, index) => {
            const k = row.ids[+index]
            const ops = line.index_handlers?.[+index]
            const n = convert(values[+index] ?? 0, Array.isArray(ops) ? ops : [])
            if (n === undefined || typeof stats[k] !== 'number') {
              valid = false
              return ''
            }
            return (line.format?.[index] === '+#' && n >= 0 ? '+' : '') + n
          })
          .replace(/\[(?:[^\]|]*\|)?([^\]]+)\]/g, '$1')
          .trim()
        if (!valid) continue
        for (const k of row.ids) used.add(k)
        if (result && !row.hidden) output.push(result)
        break
      }
    }
    return [...new Set(output)]
  }
}
