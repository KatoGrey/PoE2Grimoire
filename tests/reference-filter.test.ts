import { expect, it } from 'vitest'
import { amuletTargetKey, matchingRecipe, runeFitsSlot, runeLimitLabel } from '../src/shared/reference-filter'
import type { AnointCatalogEntry } from '../src/shared/reference-types'

const ire = { id: 'ire', name: 'Diluted Liquid Ire', tier: 1 }
const guilt = { id: 'guilt', name: 'Diluted Liquid Guilt', tier: 2 }
const chalice: AnointCatalogEntry = {
  passiveKey: 'life_flasks62', passiveName: 'Deep Chalice',
  emotions: [ire, ire, guilt], stats: [], anointOnly: false
}
const sand = { ...chalice, passiveKey: 'attack_speed38', passiveName: 'Quick Sand', emotions: [ire, guilt, ire] }

it('uses quantities when looking for possible crafts and never spends the same emotion twice', () => {
  expect(matchingRecipe(chalice, ['ire', 'guilt'], 'reverse')).toBe(false)
  expect(matchingRecipe(chalice, ['ire', 'guilt', 'guilt'], 'reverse')).toBe(false)
  expect(matchingRecipe(chalice, ['ire', 'guilt', 'ire'], 'reverse')).toBe(true)
  expect(matchingRecipe(chalice, ['ire', 'ire', 'guilt', 'guilt'], 'reverse')).toBe(true)
  const triple = { ...chalice, emotions: [ire, ire, ire] }
  expect(matchingRecipe(triple, ['ire', 'ire'], 'reverse')).toBe(false)
  expect(matchingRecipe(triple, ['ire', 'ire', 'ire'], 'reverse')).toBe(true)
})

it('distinguishes two outcomes with the same ingredients in different orders', () => {
  const order = ['ire', 'guilt', 'ire']
  expect(matchingRecipe(chalice, order, 'exact')).toBe(false)
  expect(matchingRecipe(sand, order, 'exact')).toBe(true)
  expect(matchingRecipe(sand, ['ire', 'guilt'], 'exact')).toBe(false)
  expect(matchingRecipe(sand, [...order, 'guilt'], 'exact')).toBe(false)
})

it('does not tag a different recipe with the same notable name as the amulet target', () => {
  const sameName = { ...sand, passiveName: chalice.passiveName }
  const target = { passiveId: 1, passiveName: chalice.passiveName, emotions: [] }
  expect(amuletTargetKey([chalice, sand], target)).toBe('life_flasks62')
  expect(amuletTargetKey([chalice, sameName], target)).toBeUndefined()
  expect(amuletTargetKey([chalice, sameName], {
    ...target, emotions: [ire.name, guilt.name, ire.name]
  })).toBe('attack_speed38')
  expect(amuletTargetKey([chalice], { ...target, emotions: ['ire', 'guilt', 'ire'] })).toBeUndefined()
})

it('keeps quarterstaves and sceptres out of Wand or Staff while including shared caster effects', () => {
  for (const slot of ['Quarterstaff', 'Quarterstaff or Spear', 'Sceptre', 'Focus', 'One Hand Mace or Quarterstaff'])
    expect(runeFitsSlot(slot, 'Wand or Staff')).toBe(false)
  for (const slot of ['Wand', 'Staff', 'Caster Weapon', 'Martial Or Caster Weapon', 'Martial Weapon Wand or Staff', 'All'])
    expect(runeFitsSlot(slot, 'Wand or Staff')).toBe(true)
  expect(runeFitsSlot('Quarterstaff', 'Martial Weapon')).toBe(true)
  expect(runeFitsSlot('Sceptre', 'Sceptre')).toBe(true)
  expect(runeFitsSlot('Caster Weapon', 'Sceptre')).toBe(true)
  expect(runeFitsSlot('Wand or Staff', 'Sceptre')).toBe(false)
})

it('handles universal effects and specific shield, focus and martial slots', () => {
  expect(runeFitsSlot('All', 'Armour')).toBe(true)
  expect(runeFitsSlot('All', 'Martial Weapon')).toBe(true)
  expect(runeFitsSlot('Non-parrying Shields', 'Armour')).toBe(true)
  expect(runeFitsSlot('Buckler or Targe', 'Armour')).toBe(true)
  expect(runeFitsSlot('Focus', 'Armour')).toBe(true)
  expect(runeFitsSlot('Talisman', 'Martial Weapon')).toBe(true)
  expect(runeFitsSlot('Trap', 'Martial Weapon')).toBe(true)
})

it('distinguishes named shared limits from individual socket limits', () => {
  expect(runeLimitLabel({ group: 'GenericLimit1', count: 1 })).toBe('Limit 1')
  expect(runeLimitLabel({ group: 'AncientAugment', count: 1 })).toContain('Ancient Augment')
  expect(runeLimitLabel({ group: 'AldursLegacyLimit1', count: 1 })).toContain("Aldur's Legacy")
})
