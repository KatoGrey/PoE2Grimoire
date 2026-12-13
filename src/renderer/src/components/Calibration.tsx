import {useEffect, useState} from 'react'
import type { InlayHint } from '@shared/poe2-types'
import { FieldCard } from './FieldCard'
import { streamChecklist, type PreferredSide } from '@shared/inspection'
import type { AppState, Settings } from '@shared/types'
import { poe2 } from '@r/lib/bridge'

type Sample = 'viewport'|'1080'|'1440'
type Result = {result:'ready'|'partial'|'failed'|'unavailable'; elapsed:number}
const messages = {
  ready:'Both labels recognized',
  partial:'One label recognized. Try larger game text.',
  failed:'Neither label recognized. Check English OCR.',
  unavailable:'Reader unavailable. Check English OCR and restart Grimoire.'
}

function Practice({ stream }: { stream: boolean }) {
  const [open, setOpen] = useState(false)
  const [scene, setScene] = useState<'gloves' | 'weapon' | 'partial'>('gloves')
  const [hint, setHint] = useState<InlayHint | null>()
  useEffect(() => {
    if (!open) return
    let live = true
    setHint(undefined)
    void poe2.invoke('inlay:practice', scene).then(result => { if (live) setHint(result) })
      .catch(() => { if (live) setHint(null) })
    return () => { live = false }
  }, [open, scene, stream])
  return <details className="field-practice" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Preview Smart Hover</summary>
    <div className="ex-options" role="group" aria-label="Practice item">
      {(['gloves', 'weapon', 'partial'] as const).map((id,i) =>
        <button key={id} type="button" onClick={() => setScene(id)}
          aria-pressed={id === scene}>{['Gloves', 'Weapon', 'Partial read'][i]}</button>)}
    </div>
    {hint ? <FieldCard hint={hint}/> : <p>{hint === null ? 'Preview unavailable' : 'Loading preview…'}</p>}
    <p>Sample gear and goals. No screen capture. Set your own targets in Build → Gear → Personal goals.</p>
  </details>
}

export function Calibration({state,patch}:{state:AppState;patch:(v:Partial<Settings>)=>void}) {
  const {settings,displays,game}=state
  const {inlay}=settings
  const mode=!settings.geForceNow?'local':settings.geForceNowBrowser?'browser':'desktop'
  const [busy,waiting]=useState(false)
  const [error,failed]=useState(false)
  const [result,show]=useState<Result>()
  const [picked,pick]=useState('')
  const [sample,select]=useState<Sample>(mode==='local'?'viewport':'1080')
  const display=displays.find(d=>d.id===picked)??displays.find(d=>d.hasGame)??displays.find(d=>d.id===settings.display)??displays.find(d=>d.primary)??displays[0]
  const which=display?.id
  const side=(which && inlay.sides?.[which]) || 'auto'
  const change = (data:Partial<Settings['inlay']>)=>patch({inlay:{...inlay,...data}})
  const host=streamChecklist(mode,game.cloud,game.foreground,inlay.hover&&(inlay.prices||inlay.guide))
  const linked=game.cloud==='bound'
  const last = state.inlayStatus?.lastRead
  const test=async()=>{
    waiting(true)
    show(undefined)
    try {show(await poe2.invoke('inlay:sample',sample))}
    catch {show({result:'unavailable',elapsed:0})}
    finally{waiting(false)}
  }
  return <section className="settings-section read-calibration">
    <div className="settings-section-title">Inspection setup</div>
    <div role="group" aria-label="Game client" className="ex-options">
      {(['local','desktop','browser'] as const).map((kind,i)=><button type="button" key={kind}
        aria-pressed={mode===kind}
        onClick={()=>{
          failed(false)
          patch({geForceNow:kind!=='local',geForceNowBrowser:kind==='browser'})
        }}>{['Local PC','GFN app','GFN browser'][i]}</button>)}
    </div>
    <div className="read-steps">
      <b>{mode==='local'?(game.running?'Game detected':'Local PC'):linked?'Stream linked':game.cloud==='detected'?'Stream detected':game.cloud==='candidate'?'Confirm this stream':'Waiting for GeForce NOW'}</b>
      <span>{host.message}</span>
      {(host.action==='link'||linked) && <button className="btn btn-sm" onClick={()=>void poe2.invoke('cloud:bind',!linked).then(ok=>failed(!ok)).catch(()=>failed(true))}>
        {linked?'Unlink session':'Link this PoE 2 session'}</button>}
      {host.action==='enable' && <button className="btn btn-sm" onClick={()=>change({hover:true,guide:true,autoHover:false})}>Enable manual inspection</button>}
      {error && <small role="alert">Focus your stream and return here within a minute.</small>}
      {mode==='browser' && <small>Use a dedicated window for play.geforcenow.com. Confirm only while playing PoE 2. Unlink before changing tabs.</small>}
      {mode!=='local' && <>
        <small>Set your level manually. Cloud play pauses local log tracking and item copies. Use Planner → GeForce NOW to export.</small>
        <label>Shift+F8 delay · {inlay.streamDelay??0} ms
          <input aria-label="Stream inspection delay" type="range" min="0" max="1000" step="50" value={inlay.streamDelay??0} onChange={e=>change({streamDelay:Number(e.target.value)})}/>
        </label>
      </>}
      <span className="read-last">{last && last.stream===(mode!=='local') ?
        'Last '+(last.stream?'stream':'game')+' scan · '+last.message+' · '+last.elapsed+' ms · '+new Date(last.at).toLocaleTimeString() :
        'No manual scan recorded for this client yet.'}</span>
    </div>
    <Practice stream={mode !== 'local'}/>
    <div className="read-steps">
      <b>Check text recognition</b>
      <small>Tests two generated labels locally. No desktop capture or connection to the game.</small>
      <div className="read-test">
        <select className="field-select" aria-label="Test frame" disabled={busy} value={sample} onChange={e=>{select(e.target.value as Sample);show(undefined)}}>
          <option value="viewport">Ultrawide · 5120 × 1440</option>
          <option value="1080">Compressed · 1080p</option>
          <option value="1440">Compressed · 1440p</option>
        </select>
        <button className="btn btn-sm" disabled={busy} onClick={()=>void test()}>{busy?'Reading…':'Run test'}</button>
      </div>
      {result && <span aria-live="polite" className="read-last">{messages[result.result]} · {result.elapsed} ms</span>}
    </div>
    {display && <div className="read-steps">
      <b>Item card position</b>
      <select className="field-select" aria-label="Placement display" value={display.id} onChange={e=>pick(e.target.value)}>
        {displays.map(d=><option key={d.id} value={d.id}>{d.label} · {d.width} × {d.height}{d.hasGame?' · Game':''}</option>)}
      </select>
      <div className="read-scene" data-side={side} aria-hidden><span>Item card</span><b>Tooltip</b><span>Item card</span></div>
      <div className="ex-options" role="group" aria-label="Preferred side">
        {(['left','auto','right'] as PreferredSide[]).map(s=><button key={s} aria-pressed={s===side}
          onClick={()=>change({sides:{...inlay.sides,[display.id]:s},adaptive:true})}>{s==='auto'?'Best fit':s==='left'?'Left':'Right'}</button>)}
      </div>
      <small>Saved per monitor. Grimoire uses the nearest clear space if the preferred side is blocked.</small>
    </div>}
  </section>
}
