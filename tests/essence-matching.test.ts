import { it, expect } from 'vitest'
import { craftTemplate, matchEssence } from '@shared/craft-base'
import { buildReferenceCatalog } from '../src/main/gamedata/reference-data'
import { createGameDataLookup } from '../src/main/gamedata/lookup'
import type { Poe2GearItem, PriorityStat } from '@shared/poe2-types'

const gear = {
  slot: 'Weapon',
  baseType: 'Simple Dagger',
  itemClass: 'Dagger',
  implicits: [],
  explicits: []
} as unknown as Poe2GearItem
const item = { ...craftTemplate(gear), rarity: 'magic' as const }
const attack = { id: 'local_attack_speed_+%', label: '#% increased Attack Speed', required: true, rank: 1 }
const prio = (id: string, label: string): PriorityStat => ({ ...attack, id, label })
const fallback = buildReferenceCatalog(undefined, undefined, createGameDataLookup({})).essences
it('uses the base class, never derives a caster type from a hand slot', () => {
  expect(item.itemClass).toBe('Dagger')
  expect(craftTemplate({ ...gear, itemClass: undefined, baseType: 'Unknown' }).itemClass).toBe('Unknown class')
  expect(craftTemplate({ ...gear, slot: 'Offhand', itemClass: 'Quiver' }).itemClass).toBe('Quiver')
  const legacy = { ...gear, itemClass: undefined, name: 'Shield Breaker' }
  expect(craftTemplate({ ...legacy, baseType: 'Shortbow' }).itemClass).toBe('Bows')
  expect(craftTemplate({ ...legacy, baseType: 'Unknown' }).itemClass).toBe('Unknown class')
  expect(craftTemplate({ ...legacy, baseType: 'Quarterstaves' }).itemClass).toBe('Quarterstaves')
})
it('does not alias different classes or apply essences to incompatible rarity', () => {
  expect(matchEssence(item, [attack], fallback)?.essence.name).toBe('Essence of Haste')
  expect(matchEssence({ ...item, rarity: 'normal' }, [attack], fallback)).toBeUndefined()
  expect(matchEssence({ ...item, rarity: 'rare' }, [attack], fallback)).toBeUndefined()
  expect(matchEssence({ ...item, itemClass: 'Boots' }, [attack], fallback)).toBeUndefined()
  const bowOnly = [
    {
      ...fallback[0],
      targetRarity: 'magic' as const,
      modEffects: [
        {
          category: 'Bow',
          itemClasses: ['Bow'],
          statIds: [attack.id],
          statSummary: '10% increased Attack Speed'
        }
      ]
    }
  ]
  expect(matchEssence({ ...item, itemClass: 'Crossbows' }, [attack], bowOnly)).toBeUndefined()
  expect(matchEssence({ ...item, itemClass: 'Bows' }, [attack], bowOnly)).toBeDefined()
})
it('filters rare-only replacements and mismatched modifiers even with a similar name or tier', () => {
  const data = {
    items: {
      x: {
        name: 'Celestial Alloy',
        properties: { description: 'Removes a random modifier and augments a [ItemRarity|Rare] item' }
      },
      y: {
        name: 'Greater Essence of Haste',
        properties: {
          description:
            'Upgrades a [ItemRarity|Magic] item to a [ItemRarity|Rare] item, adding a guaranteed modifier'
        }
      }
    },
    essence_categories: { Dagger: { item_classes: ['Dagger'] } },
    essences: {
      x: { tier: 1, mods: [{ type: 'Dagger', mod: 'attack' }] },
      y: { tier: 0, mods: [{ type: 'Dagger', mod: 'attack' }] }
    },
    mods: { attack: { stats: [{ id: attack.id, min: 14, max: 18 }], generation_type: 'suffix' } }
  }
  const catalog = buildReferenceCatalog(data, undefined, createGameDataLookup({ data }))
  expect(matchEssence(item, [attack], catalog.essences)?.essence.name).toBe('Greater Essence of Haste')
  expect(
    matchEssence(
      item,
      [attack],
      catalog.essences.filter((e) => e.id === 'x')
    )
  ).toBeUndefined()
  expect(
    matchEssence(
      item,
      [prio('melee_skill_gem_level_+', '+# to Level of all Melee Skills')],
      [
        {
          ...catalog.essences.find((e) => e.id === 'y')!,
          modEffects: [
            {
              category: 'Dagger',
              itemClasses: ['Dagger'],
              statSummary: '+1 to Level of all Spell Skills',
              statIds: ['spell_skill_gem_level_+']
            }
          ]
        }
      ]
    )
  ).toBeUndefined()
})
it('refuses vague class matches and conflicting stat IDs', () => {
  const intel = prio('additional_intelligence', '+# to Intelligence')
  expect(matchEssence({ ...item, itemClass: 'Boots' }, [intel], fallback)).toBeUndefined()
  expect(
    matchEssence(
      { ...item, itemClass: 'Boots' },
      [prio('base_fire_damage_resistance_%', '+#% to Fire Resistance')],
      fallback
    )?.essence.name
  ).toBe('Essence of Insulation')
})
