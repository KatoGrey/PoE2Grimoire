import type { GameStatus } from './types'

export type PreferredSide = 'left'|'right'|'auto'
export type SideMap = Partial<Record<string,PreferredSide>>

export function normalizeSides(raw:unknown): SideMap {
  if (!raw || typeof raw!=='object' || Array.isArray(raw)) return {}
  return Object.fromEntries(Object.entries(raw).filter(([id,side])=>
    /^-?\d{1,15}$/.test(id) && (side==='left'||side==='right')).slice(0,32))
}

export function feedback(lines:number, nearby:number, hits:number, matched:boolean) {
  const labels = hits+' label'+(hits===1?'':'s')
  if (matched) return hits?'Matched · '+labels:'Matched tooltip'
  if (!lines) return 'No readable text'
  if (!nearby && hits) return labels+' · Point at one'
  return 'No match'+(hits?' · '+labels:' nearby')
}

export function diagnostic(texts:string[]): 'ready'|'partial'|'failed' {
  const text=texts.join(' ').replace(/\s+/g,' ').toUpperCase()
  const matches=['DIVINE ORB','VIPER STRIKE'].filter(title=>text.includes(title))
  return matches.length===2?'ready':matches.length===1?'partial':'failed'
}

export function streamChecklist(mode:'local'|'desktop'|'browser',state:GameStatus['cloud'], focused:boolean, enabled:boolean) {
  if (mode!=='local') {
    if(state==='candidate')return {action:'link',message:'Confirm the focused PoE 2 stream before inspecting.'}
    if(state!=='bound' && state!=='detected')return {action:'open',message:mode==='browser'?'Open the stream in its own browser window and click inside it.':'Start PoE 2 in GeForce NOW and click in the game.'}
  }
  if(!enabled)return {action:'enable',message:'Turn on manual inspection and enable build hints or prices.'}
  if(!focused)return {action:'focus',message:'Focus the game, hold the pointer over an English tooltip and press Shift+F8.'}
  return {action:'read',message:'Hold the pointer over an English tooltip and press Shift+F8 once.'}
}
