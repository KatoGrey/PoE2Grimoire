import { expect, it } from 'vitest'
import { parseExchangeQuery, findCommands } from '../src/shared/command-search'
it('understands in-game currency names, abbreviations and whole-quantity conversions', () => {
  expect(parseExchangeQuery('2 div to ex')).toEqual({ quantity: 2, from: 'Divine Orb', to: 'Exalted Orb' })
  expect(parseExchangeQuery('100ex')).toEqual({ quantity: 100, from: 'Exalted Orb', to: 'Divine Orb' })
  expect(parseExchangeQuery('3 Regal Orbs → chaos')).toEqual({
    quantity: 3,
    from: 'Regal Orb',
    to: 'Chaos Orb'
  })
  expect(parseExchangeQuery('div / ex')).toEqual({ quantity: 1, from: 'Divine Orb', to: 'Exalted Orb' })
  expect(parseExchangeQuery('5 exa in divines')).toEqual({ quantity: 5, from: 'Exalted Orb', to: 'Divine Orb' })
  for (const invalid of [
    '0 div',
    '-1ex',
    '1e2 ex',
    '3.3 div',
    'div to divine',
    'x',
    '10d cold damage',
    '18000000ex',
    'div to',
    '100 div to nope'
  ])
    expect(parseExchangeQuery(invalid)).toBeUndefined()
})
it('keeps complete-token hits above secondary descriptions and ignores empty commands', () => {
  const list = [
    { name: 'Catalog', terms: 'hide overlay' },
    { name: 'Hide overlay', terms: 'pause game' },
    { name: 'Overlay layout', terms: 'hud' }
  ]
  expect(findCommands(list, 'hide')).toEqual([list[1], list[0]])
  expect(findCommands(list, 'ov lay')).toEqual([list[2]])
  expect(findCommands(list, '   ')).toEqual([])
})
