import { recent } from './deal-math'
import { isCategory, type EconomyCategory, type EconomyResponse, type EconomyRow } from './economy'
export type Goal = { unit: string; price: number; side: 'below' | 'above' }
export type Goals = Partial<Record<string, Goal>>
export const goalKey = (type: EconomyCategory, id: string) => type + '|' + id
export const goalFor = (goals: Goals, type: EconomyCategory, id: string) => goals[goalKey(type, id)]
export const describeGoal = (goal: Goal) => (goal.side === 'below' ? '≤ ' : '≥ ') + goal.price + ' ' + goal.unit
export function parseGoals(raw: string | null) {
  const result: Goals = {}
  try {
    const source = JSON.parse(raw ?? '{}')
    for (const [key, item] of Object.entries(source)) {
      if (!key.includes('|') || !isCategory(key.split('|')[0]) || !item || typeof item !== 'object') continue
      const { side, price, unit } = item as Goal
      if (
        (side === 'below' || side === 'above') &&
        typeof unit === 'string' &&
        /^[a-zA-Z\d-]{1,50}$/.test(unit) &&
        Number.isFinite(price) &&
        price > 0
      )
        result[key] = { side, price, unit }
    }
  } catch {
    /* Corrupt preference data must not disable pricing. */
  }
  return result
}
export function threshold(
  data: EconomyResponse | undefined,
  row: EconomyRow,
  goal: Goal,
  league: string,
  now = Date.now()
) {
  if (!recent(data, league, now) || goal.unit !== data.unit || !Number.isFinite(row.price) || row.price <= 0)
    return 'unknown'
  return (goal.side === 'below' ? row.price <= goal.price : row.price >= goal.price) ? 'hit' : 'watch'
}
