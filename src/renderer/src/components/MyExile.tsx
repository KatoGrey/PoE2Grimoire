import { useState } from 'react'
import type { AppState } from '@shared/types'
import type { CampaignReward } from '@shared/journey'
import type { EconomyResponse } from '@shared/economy'
import type { Poe2GearItem, SkillStep } from '@shared/poe2-types'
import { buildExaltedRatesMap, formatExAmount, lootLeague, summarizeSessionLoot } from '@shared/session-loot'
import { attributes, isResistance, readVitals, vitals, type Advice, type Vitals } from '@shared/my-exile'
import { poe2 } from '@r/lib/bridge'
import { usePlayAdvice } from '@r/lib/use-play-advice'
import { Sigil } from './Sigil'

const fields = Object.keys(vitals) as (keyof Vitals)[]

function StatEditor({values,close}:{values:Vitals;close:()=>void}) {
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  return <form className="ex-stats-form" onSubmit={async event=>{
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    const raw = Object.fromEntries(fields.filter(k=>data.get(k)!=='').map(k=>[k, Number(data.get(k))]))
    const playerStats=readVitals(raw)
    if (Object.keys(playerStats).length!==Object.keys(raw).length) {setError(true);return}
    setBusy(true)
    try {await poe2.invoke('character:patch',{playerStats}); close()}
    catch {setError(true);setBusy(false)}
  }}>
    <p>Enter Set I totals including gear. Use uncapped resistances. Leave unknowns blank and update after swaps. These values inform item warnings.</p>
    <div>{fields.map(k=><label key={k}>{vitals[k]}{isResistance(k)?' %':''}
      <input name={k} className="field-input" type="number" min={isResistance(k)?-999:0} max={isResistance(k)?999:9999999}
        step={1} defaultValue={values[k]} placeholder="—" />
    </label>)}</div>
    {error && <p role="alert">Couldn’t save these totals. Check the values and try again.</p>}
    <footer><button className="btn btn-primary" disabled={busy}>Save totals</button>
      <button className="btn" type="button" onClick={close}>Cancel</button></footer>
  </form>
}

interface Props {
  state:AppState
  variant:number
  next?:SkillStep
  rates?:EconomyResponse
  now:number
  targets:Poe2GearItem[]
  reward?:CampaignReward
  act:(target:Advice['target'])=>void
}

export function MyExile({state,variant,next,rates,now,targets,reward,act}:Props) {
  const {character:char,companion:c}=state
  const [expanded, expand]=useState(false)
  const [editing, edit]=useState(false)
  const [more, showMore]=useState(false)
  const {advice,gear,journey,stats,step}=usePlayAdvice(state,variant,reward,next,targets)
  const league=lootLeague(state)
  const loot=summarizeSessionLoot(state.sessionLoot ?? [],journey?.startedAt,now,journey?.visits??0,buildExaltedRatesMap(rates,league,now))
  const route=c.passiveNextSteps?.[0]
  const count=Object.keys(stats).length
  return <section className="ex-panel" aria-label="My Exile">
    <div className="ex-metrics">
      <button onClick={()=>expand(!expanded)} aria-expanded={expanded}>
        <small>My Exile</small><strong>{count ? (stats.life!==undefined?stats.life+' life':'View stats'):'Enter totals'} {expanded?'▴':'▾'}</strong>
      </button>
      <button onClick={()=>act('skills')} title="Active stage reservation / capacity before reservations">
        <small>Spirit · {char.spirit.manual?'saved':'est.'}</small><strong>{step?step.totalSpirit:'—'} / {char.spirit.total}</strong>
      </button>
      <button onClick={()=>act('gear')}><small>Gear goals</small><strong>{!c.guideKey?'Add a build':targets.length+' unchecked'}</strong></button>
      <button onClick={()=>act('journey')} title={league+' · '+(loot.unpricedCount ? loot.unpricedCount+' unpriced entries · Known value only':'Session loot')}>
        <small>Session loot</small><strong>{loot.dropCount?formatExAmount(loot.totalExalted)+' ex'+(loot.unpricedCount?' + ?':''):'Log drop'}</strong>
      </button>
    </div>
    {expanded && <div className="ex-details">
      <div><b>Character sheet</b><span>{char.statsAt?'Entered '+new Date(char.statsAt).toLocaleDateString():'No saved totals'}</span>
        {!editing && !!count && <button className="btn btn-sm" onClick={()=>edit(true)}>Edit totals</button>}
      </div>
      {editing || !count ? <StatEditor values={stats} close={()=>{ edit(false);if(!count)expand(false) }}/> : <dl>
        {fields.map(k=><div key={k}><dt>{vitals[k]}</dt><dd>{stats[k]===undefined?'—':String(stats[k])+(isResistance(k)?'%':'')}</dd></div>)}
      </dl>}
      <p>{gear.count ? 'My Gear · Set I · '+gear.count+' saved items. Highest requirements '+attributes.map(k=>k.toUpperCase()+' '+(gear.requirements[k]??'—')).join(' / ')+'.':'Copy equipped items and choose Save to My Gear to compare requirements.'}</p>
    </div>}
    {!!advice.length && <div className="ex-advice">
      <header><Sigil name="build"/><b>Next steps</b>
        {advice.length>1 && <button aria-expanded={more} onClick={()=>showMore(!more)}>{more?'Show first':'View all · '+advice.length} {more?'▴':'▾'}</button>}
      </header>
      {advice.slice(0,more?undefined:1).map(item=>
        <button key={item.id} onClick={()=>act(item.target)}>
          <span><strong>{item.heading}</strong><small>{item.detail}</small></span>
          <span>{{journey:'Journey',tree:'Passives',gear:'Gear',skills:'Skills',level:'Level',stage:'Preview'}[item.target]} ›</span>
        </button>)}
    </div>}
    {route && <button className="ex-route" onClick={()=>act('tree')}>
      <Sigil name="tree"/><span>{c.passivePosition?.confirmed?'Marked':'Estimated'} · Next #{route.order} <b>{route.name}</b></span>
      <span>Open tree ›</span>
    </button>}
  </section>
}
