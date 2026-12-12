import { describe, expect, it } from 'vitest'
import { createGameDataLookup } from '../src/main/gamedata/lookup'
import { buildPoe2Sheet } from '../src/main/build/sheet'
import type { GuideDoc } from '../src/shared/types'

describe('Maxroll art', () => {
  const lookup = createGameDataLookup({
    data: {
      icons: { '2dart/skillicons': ['a', 'strike'], 'gems/new': ['support'], daggers: ['knife'] },
      active_skills: {
        strikeSkill: { icon: '2dart/skillicons/strike', description: 'Deal [Physical|Physical damage].' }
      },
      granted_effects: { strikeEffect: { active_skill: 'strikeSkill' } },
      items: {
        strike: {
          name: 'Strike',
          item_class: 'Active Skill Gem',
          skill_gem: { effects: [{ granted_effect: 'strikeEffect' }] }
        },
        support: {
          name: 'Impact',
          item_class: 'Support Skill Gem',
          visual_identity: { dds_file: 'gems/new/support' }
        },
        knife: { name: 'Knife', visual_identity: { dds_file: 'daggers/knife' } }
      }
    }
  })
  it('uses linked active skill art and inventory tile zero', () => {
    expect(lookup.gemById('strike').icon).toMatch(/2dart\.skillicons\.webp.*#tile=1$/)
    expect(lookup.gemById('strike').description).toBe('Deal Physical damage.')
    expect(lookup.gemById('support').icon).toMatch(/gems\.new\.webp.*#tile=0$/)
    expect(lookup.itemBase('knife').icon).toMatch(/daggers\.webp.*#tile=0$/)
  })
  it('brings slot advice into equipment hovers', () => {
    const doc = {
      key: 'key',
      title: 'Test',
      profile: {
        data: {
          items: { 1: { base: 'knife' } },
          profiles: [
            {
              equipment: {
                variants: [
                  {
                    items: { Weapon: 1 },
                    slotMetadata: {
                      Weapon: { notes: { root: { children: [{ children: [{ text: 'Try attack speed.' }] }] } } }
                    }
                  }
                ]
              }
            }
          ]
        }
      }
    } as unknown as GuideDoc
    expect(buildPoe2Sheet(doc, 0, lookup).gear.find((x) => x.slot === 'Weapon')?.notes).toBe('Try attack speed.')
  })
})
