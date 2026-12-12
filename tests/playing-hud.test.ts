import { createElement as h } from 'react'
import { renderToStaticMarkup as render } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { DEFAULT_CHARACTER, DEFAULT_SETTINGS, type AppState } from '@shared/types'
import { PlayCard } from '@r/hud/PlayCard'
import { boardValue } from '@r/lib/inspection'

const make = () => ({
  settings: { ...DEFAULT_SETTINGS, journey:{enabled:true, path:''} },
  character:{ ...DEFAULT_CHARACTER, level:20 },
  library:[],
  journey:{status:'watching',level:21},
  companion:{
    checkedGems:{}, passiveNextSteps:[{order:19,name:'Arcane Surge'}],
    skillStep:{index:0,name:'Act 2',totalSpirit:0,groups:[
      {id:'a',active:{id:'va',name:'Ice Nova'}, supports:[
        {id:'1',name:'Too early',requiredLevel:38},{id:'2',name:'Spell Echo',requiredLevel:18}
      ]}
    ]}
  }
} as unknown as AppState)

describe('Playing HUD', () => {
  it('does not assume a logged level is the player’s or treat an estimate as confirmed', () => {
    const state=make()
    const html=render(h(PlayCard,{state}))
    expect(html).toContain('Confirm level 21')
    expect(html).toContain('Estimated')
    expect(html).toContain('Arcane Surge')
    expect(html).not.toContain('Spell Echo')
    expect(state.character.level).toBe(20)
  })
  it('uses level-eligible supports and ignores local log activity while streaming', () => {
    const state=make()
    state.settings.geForceNow=true
    const html=render(h(PlayCard,{state}))
    expect(html).toContain('Spell Echo for Ice Nova')
    expect(html).toContain('Socket 2')
    expect(html).not.toMatch(/Confirm level|Too early/)
  })
  it('avoids one-of-itself rates without relabeling unavailable conversions', () => {
    const orb={name:'Divine Orb',price:1}
    expect(boardValue(orb, 'divine', {})).toBeUndefined()
    expect(boardValue(orb, 'divine', {'Divine Orb':200})).toBe('200 exalted')
    expect(boardValue({...orb,name:'Exalted Orb'},'exalted',{'Exalted Orb':1})).toBeUndefined()
    expect(boardValue({name:'Chaos Orb',price:0.1},'divine',{})).toBe('0.1 divine')
  })
})
