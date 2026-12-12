import { currencyCatalog } from './exchange'
import { readCount } from './deal-math'
const aliases = new Map<string, string>()
for (const [name, , id] of currencyCatalog) {
  const key = name.toLowerCase()
  aliases.set(key, name)
  aliases.set(key.replace(/ orbs?$/, ' orbs'), name)
  aliases.set(key.replace(/^orb of /, 'orbs of '), name)
  if (id) aliases.set(id, name)
}
for (const a of ['div', 'divines', 'd']) aliases.set(a, 'Divine Orb')
for (const a of ['ex', 'exalts', 'exalt', 'exa', 'e']) aliases.set(a, 'Exalted Orb')
aliases.set('c', 'Chaos Orb')
export function parseExchangeQuery(input: string) {
  const q = input.trim().toLowerCase().replaceAll('’', "'").replace(/\s+/g, ' ')
  const parts = q.split(/\s+(?:to|in)\s+|\s*(?:→|->|\/)\s*/)
  if (parts.length > 2) return
  const match = /^(\d+)?\s*([a-z].*)$/.exec(parts[0])
  if (!match || q.length < 2) return
  const quantity = readCount(match[1] ?? '1')
  const from = aliases.get(match[2])
  const to = parts.length === 2 ? aliases.get(parts[1]) : from === 'Exalted Orb' ? 'Divine Orb' : 'Exalted Orb'
  if (!quantity || !from || !to || from === to) return
  return { quantity, from, to }
}
export function findCommands<T extends { name: string; terms?: string }>(list: T[], query: string) {
  const q = query.trim().toLowerCase()
  if (!q) return []
  const words = q.split(/\s+/g)
  const rank = (row: T) => {
    const name = row.name.toLowerCase()
    if (name === q) return 0
    if (name.startsWith(q)) return 1
    const tokens = name.split(/\W+/)
    if (words.every((w) => tokens.some((t) => t.startsWith(w)))) return 2
    const extra = [...tokens, ...(row.terms ?? '').toLowerCase().split(/\W+/)]
    return words.every((w) => extra.some((t) => t.startsWith(w))) ? 3 : 4
  }
  return list.filter((row) => rank(row) < 4).sort((a, b) => rank(a) - rank(b))
}
