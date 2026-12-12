import { describe, expect, it } from 'vitest'
import { readVitals, rankNeeds, equippedStats, missingLinks } from '../src/shared/my-exile'
import type { SkillStep, ParsedEquipment } from '../src/shared/poe2-types'

describe('My Exile', () => {
  it('keeps intentional zero and negative resistances, and does not invent character data', () => {
    expect(readVitals({ fire: 0, cold: -14, str: -1, dex: '', armour: null, life: 'abc', bad: 7 })).toEqual({fire:0, cold:-14})
    expect(rankNeeds({stats:{}, level:20, needs:[], requirements:{str:50}})).toEqual([])
    expect(rankNeeds({stats:{fire:0}, level:20, needs:[], requirements:{}})[0].detail).toContain('75')
  })
  it('ranks hard blockers and flags the source of requirements, avoids claiming a guessed Spirit deficit', () => {
    const list = rankNeeds({stats:{str:20,fire:42},level:20,needs:[],requirements:{str:34},spirit:{total:100,required:110,manual:false},next:{name:'Act 3',minLevel:32}})
    expect(list.map(x=>x.id)).toEqual(['attributes','resistance','stage'])
    expect(list[0].detail).toContain('14')
    expect(list[1].detail).toContain('33')
    expect(rankNeeds({level:20,stats:{},needs:[],requirements:{},spirit:{total:60,required:90,manual:true}})[0].id).toBe('spirit')
  })
  it('counts only the primary weapon set, treats absent data differently from zero', () => {
    const item = {defences:{armour:20,energyShield:6},requirements:{str:45}} as unknown as ParsedEquipment
    const off = {defences:{armour:200},requirements:{str:88}} as unknown as ParsedEquipment
    expect(equippedStats({Weapon:item,Weapon2:off,Offhand:item})).toMatchObject({armour:40,energyShield:12,requirements:{str:45},count:2})
    expect(equippedStats({}).armour).toBeUndefined()
  })
  it('only recommends unchecked reachable sockets in enabled groups', () => {
    const gem=(name:string)=>({name,id:name})
    const group = {active:gem('Shroud'), supports:[gem('First'),gem('Second'),gem('Third')]}
    const step = {groups:[group,{...group,enabled:false}]} as unknown as SkillStep
    expect(missingLinks(step, [2], (_,id)=>id==='First')).toEqual([{skill:'Shroud',name:'Second',socket:2}])
    expect(missingLinks(step, [0], ()=>false)).toEqual([])
  })
})
