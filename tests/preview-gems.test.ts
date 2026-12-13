import { describe, expect, it } from 'vitest'
import { createGameDataLookup } from '../src/main/gamedata/lookup'
import { buildPoe2Sheet } from '../src/main/build/sheet'
import { makeNativePlan } from '../src/main/build/native-planner'
import { adviseForGem } from '../src/main/poe2/gem-advisor'
import type { GuideDoc } from '@shared/types'

const plunge = 'Metadata/Items/Gems/SkillGemBladePlunge'
const impaling = 'Metadata/Items/Gems/SupportGemImpalingBladeTwo'
const preview = 'preview10-gem-iQpOWb26'
const support = 'preview10-gem-rmyvDJ7l'

// Match the public planner's mixed preview + released game data. There are no
// names in the skill slots. The item, granted effect and active skill link the art.
const lookup = createGameDataLookup({
  data: {
    icons: {
      '2dart/skillicons': ['first', 'duelistplungingblade'],
      '2dart/skillicons/support': ['impale']
    },
    active_skills: { blade_plunge: { icon: '2dart/skillicons/duelistplungingblade', description: 'Plunge your blade.' } },
    granted_effects: { BladePlungePlayer: { active_skill:'blade_plunge' } },
    items: {
      [plunge]: { name: 'Blade Plunge', skill_gem: { crafting_level:5, effects:[{granted_effect:'BladePlungePlayer'}] } },
      [impaling]: { name: 'Impaling Blade II', skill_gem: { support_image:'2dart/skillicons/support/impale', crafting_level:3 } },
      'Metadata/Items/Gems/SkillGemRendingDash': { name: 'Rending Dash', tier:3 },
      'Metadata/Items/Gems/UniqueSkillGemRendingDash': { name: 'Rending Dash', tier:1 }
    }
  }
})

const doc: GuideDoc = {
  key:'planner:abc123', url:'https://maxroll.gg/poe2/planner/abc123', title:'Knight', patch:'1001',
  tags:[], toc:[], capturedAt:1, source:'page',
  profile:{ id:'abc123', name:'Knight', data:{items:{}, profiles:[{
    name:'Campaign', class:'StrDexFour', ascendancy:'Duelist2', version:1001,
    skills:{ steps:[{ name:'Level 23-31', skills:[{ gems:[{id:preview,level:13,quality:9}, {id:support}] }] }] },
    skillRotations:[{name:'Boss',steps:[preview,{skill:preview},{skillId:preview},{skillId:plunge,skill:preview}]}]
  }]}}
}

describe('Maxroll 1.0 preview gem compatibility', () => {
  it('recovers the linked skill and support tiles, description, acquisition and rank', () => {
    const group = buildPoe2Sheet(doc, 0, lookup).skillSteps[0].groups[0]
    expect(group.active).toMatchObject({
      id:plunge, name:'Blade Plunge', level:13, quality:9, description:'Plunge your blade.', uncutTier:5,
      icon:expect.stringMatching(/2dart\.skillicons\.webp\?tiles=2&h=[a-f0-9]{8}#tile=1$/)
    })
    expect(group.supports[0]).toMatchObject({
      id:impaling, name:'Impaling Blade II', kind:'support', tier:2, uncutTier:3,
      icon:expect.stringMatching(/support\.webp\?tiles=1&h=[a-f0-9]{8}#tile=0$/)
    })
    expect(lookup.gemAcquisition(preview)).toMatchObject({tier:5})
    expect(lookup.gemAcquisition(support)).toMatchObject({tier:3,uncutKind:'support'})
  })

  it('uses exact IDs, including the ordinary version of Rending Dash and singular Gem paths', () => {
    expect(lookup.gemById('preview10-gem-roPqnCci')).toMatchObject({id:'Metadata/Items/Gems/SkillGemRendingDash',uncutTier:3})
    expect(lookup.gemById('preview10-gem-xhH4XN4p').id).toBe('Metadata/Items/Gem/SkillGemCyclone')
    expect(lookup.gemById('preview10-gem-9PKlwJPY').id).toBe('Metadata/Items/Gems/SkillGemAscendancySquireCompanion')
    expect(lookup.gemById('preview10-gem-0Mxf2qfa').id).toBe('Metadata/Items/Gems/SkillGemChargedSlash')
    expect(lookup.gemById('preview10-gem-w7avgeBX').id).toBe('Metadata/Items/Gems/SkillGemSandScour')
    expect(lookup.gemById('preview10-gem-xzGoImTT').id).toBe('Metadata/Items/Gems/SkillGemEarthrend')
    expect(lookup.gemById('preview10-gem-9nUxURs7').id).toBe('Metadata/Items/Gems/SkillGemBladeConduit')
  })

  it('uses canonical IDs in all rotation forms and the native planner without mutating captured data', () => {
    const original = JSON.stringify(doc)
    const sheet = buildPoe2Sheet(doc, 0, lookup)
    expect(sheet.rotations[0].steps.map(s=>s.skillId)).toEqual([plunge,plunge,plunge,plunge])
    expect(sheet.rotations[0].steps.every(s => s.skillName === 'Blade Plunge')).toBe(true)
    const plan = makeNativePlan(doc, sheet, {}, lookup)
    expect(plan.skills).toBe(1)
    expect(plan.supports).toBe(1)
    expect(plan.code).toContain(plunge)
    expect(plan.code).toContain(impaling)
    expect(JSON.stringify(doc)).toBe(original)
  })

  it('matches a copied skill by name with its checked preview support and artwork', () => {
    const sheet = buildPoe2Sheet(doc, 0, lookup)
    const advice = adviseForGem({
      kind: 'skill_gem', raw: 'Blade Plunge', name: 'Blade Plunge', gemKind: 'active',
      level: 13, quality: 0, corrupted: false, gemTags: [], isSupport: false
    }, sheet, { variantIndex: 0, characterLevel: 25, checkedGems: { [impaling]: true }, lookup })
    expect(advice).toMatchObject({
      inBuild: true, gemId: plunge, skillName: 'Blade Plunge',
      recommendedSupports: [{ id: impaling, checked: true, icon: expect.stringMatching(/support\.webp\?tiles=1&h=[a-f0-9]{8}#tile=0$/) }]
    })
  })

  it('leaves ordinary IDs, case-distinct tokens and unrelated versions alone', () => {
    for (const id of [plunge,'preview10-gem-iqpOWb26','preview10-gem-abc123xy','preview11-gem-iQpOWb26','preview10-effect-iQpOWb26']) {
      expect(lookup.gemById(id).id).toBe(id)
    }
    expect(lookup.gemById(preview.toLowerCase()).icon).toBeUndefined()
  })
})
