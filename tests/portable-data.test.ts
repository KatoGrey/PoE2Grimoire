import { describe, expect, it } from 'vitest'
import { copyRecords, mergeRecords } from '../src/shared/portable-data'

const journey = 'journey:v1:build:a'
const goals = 'grimoire.goals.v1.Standard'
const market = 'grimoire.market.v1.Standard'
const stash = 'grimoire.stash.1.Standard'
const targets = 'grimoire.trade.targets.v1'

describe('local progress in private backups', () => {
  it('only selects recognized data and rejects unusable records', () => {
    const saved = copyRecords({
      'unknown': 'never', 'journey:v2': '[]', [journey]: '["a",0,"a","b"]',
      [goals]: 'broken', [market]: '{"type":"Currency","extra":"junk","watch":{"Currency":["ex"]}}',
      [stash]: '{"items": [false,{"name":"Divine Orb","count":3}],"snapshots":[null],"searches":["ex",99]}',
      [targets]: 'false', 'grimoire.comparison.v1.abc': '{}'
    })
    expect(Object.keys(saved).sort()).toEqual([journey, market, stash].sort())
    expect(JSON.parse(saved[journey])).toEqual(['a', 'b'])
    expect(JSON.parse(saved[market])).toEqual({ type: 'Currency', watch: { Currency: ['ex'] } })
    expect(JSON.parse(saved[stash])).toEqual({
      items: [{ name: 'Divine Orb', count: 3 }], snapshots: [], searches: ['ex']
    })
  })

  it('merges the missing rewards, keeps the local ledger and tolerates failed writes', () => {
    const store = new Map([[journey, '["intro","hill"]'], [stash, 'existing']])
    const records = {
      [journey]: '["hill","boss"]', [stash]: '{"items":[],"snapshots":[],"searches":[]}',
      [market]: '{"type":"Currency","watch":{}}'
    }
    const result = mergeRecords(records, {
      getItem: k => store.get(k) ?? null,
      setItem(k, value) {
        if (k === market) throw Error('full')
        store.set(k, value)
      }
    })
    expect(store.get(journey)).toBe('["intro","hill","boss"]')
    expect(store.get(stash)).toBe('existing')
    expect(result).toEqual({ added: 1, kept: 1, failed: 1 })
  })
})
