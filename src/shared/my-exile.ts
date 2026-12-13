import type { Character } from './types'
import type { SkillStep } from './poe2-types'
import type { CampaignReward } from './journey'
import { completeProperties } from './gear-measures'

export const vitals = {
  life:'Life', energyShield:'Energy shield', armour:'Armour', evasion:'Evasion',
  fire:'Fire', cold:'Cold', lightning:'Lightning', chaos:'Chaos',
  str:'Strength', dex:'Dexterity', int:'Intelligence'
}
type Vital = keyof typeof vitals
export type Vitals = Partial<Record<Vital,number>>
export const elements = ['fire','cold','lightning','chaos'] as const
export const attributes = ['str','dex','int'] as const
export const isResistance = (key: Vital) => elements.some(k => k===key)

export function readVitals(raw: unknown): Vitals {
  const values: Vitals = {}
  if (!raw || typeof raw!=='object') return values
  for (const k of Object.keys(vitals) as Vital[]) {
    const value = (raw as Vitals)[k]
    if (typeof value==='number' && Number.isSafeInteger(value) && value >= (isResistance(k)?-999:0)
      && value <= (isResistance(k)?999:9999999)) values[k] = value
  }
  return values
}

export function equippedStats(items: Character['equipped']) {
  const totals: Vitals = {}
  const unread = new Set<Vital>()
  const requirements: Vitals = {}
  let count = 0
  for (const [slot,item] of Object.entries(items)) {
    if (!item || slot==='Weapon2' || slot==='Offhand2') continue
    count++
    const properties = completeProperties(item)
    for (const key of ['armour','energyShield','evasion'] as const) {
      if (properties.unread.has(key)) unread.add(key)
      const n = properties[key]
      if (n !== undefined && Number.isFinite(n)) totals[key] = (totals[key] ?? 0)+n
    }
    for (const key of attributes) {
      const n = item.requirements?.[key]
      if (n !== undefined && Number.isFinite(n)) requirements[key] = Math.max(n,requirements[key] ?? 0)
    }
  }
  for (const key of unread) delete totals[key]
  return {...totals, requirements, count}
}

export function missingLinks(step: SkillStep|undefined,limits: readonly (number|undefined)[],checked:(i:number,id:string)=>boolean,level=100) {
  return step?.groups.flatMap((g,i)=>g.enabled===false || (g.active.requiredLevel??0)>level ? [] :
    g.supports.flatMap((gem,j)=>(gem.requiredLevel??0)>level || j >= (limits[i]??Infinity) || checked(i,gem.id) ? [] :
      [{skill:g.active.name,name:gem.name,socket:j+1}])) ?? []
}

interface Evidence {
  level:number
  stats: Vitals
  requirements: Vitals
  needs: ReturnType<typeof missingLinks>
  reward?: CampaignReward
  next?: Pick<SkillStep,'name'|'minLevel'>
  spirit?: {total:number; required:number; manual:boolean}
  gear?: {slot:string;target:string}
  recentLevel?:number
  refund?:string
}
export interface Advice {
  id:string
  heading:string
  detail:string
  target:'gear'|'journey'|'skills'|'tree'|'level'|'stage'
}

export function rankNeeds(e:Evidence) {
  const out:Advice[]=[]
  const {stats,spirit,needs,reward,next,gear}=e
  if (e.recentLevel && e.recentLevel>e.level) out.push({id:'level',heading:'Confirm level '+e.recentLevel,detail:'The game log can also include party members.',target:'level'})
  if (reward) out.push({id:'reward',heading:reward.zone+' · '+reward.reward,detail:reward.tip,target:'journey'})
  if (e.refund) out.push({id:'refund',heading:'Review the next refund',detail:e.refund,target:'tree'})
  const gaps=attributes.flatMap(k=>{
    const value=stats[k], required=e.requirements[k]
    return value!==undefined && required!==undefined && value<required ? [(required-value)+' '+vitals[k]]:[]
  })
  if (gaps.length) out.push({id:'attributes', heading:'Check your equipment requirements',detail:'Saved gear needs '+gaps.join(' and ')+' more than the totals you entered.', target:'gear'})
  if (spirit?.manual && spirit.required>spirit.total) out.push({id:'spirit',heading:'Review your Spirit budget',detail:'The active stage needs '+(spirit.required-spirit.total)+' more Spirit than your saved capacity.',target:'skills'})
  const lowest=elements.slice(0,3).filter(k=>stats[k]!==undefined && stats[k]!<75).sort((a,b)=>stats[a]!-stats[b]!)[0]
  if (lowest) out.push({id:'resistance',heading:'Raise '+vitals[lowest]+' resistance',detail:'Entered '+stats[lowest]+'% · '+(75-stats[lowest]!)+' points below the 75% reference.',target:'gear'})
  const first=needs[0]
  if(first) out.push({id:'links',heading:first.name+' for '+first.skill,detail:'Socket '+first.socket+' · First unchecked support in guide order.',target:'skills'})
  if(gear) out.push({id:'gear',heading:'Check '+gear.slot,detail:gear.target+' · An unchecked equipment goal in this stage.',target:'gear'})
  if(next) out.push({id:'stage',heading:'Prepare for '+next.name,detail:(next.minLevel?'Around level '+next.minLevel+' · ':'')+'Preview skill changes before switching.',target:'stage'})
  return out
}
