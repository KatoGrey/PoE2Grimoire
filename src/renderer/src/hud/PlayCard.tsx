import type { AppState, BuildSubTab } from '@shared/types'
import { poe2, resolveOverlayBuildMeta } from '@r/lib/bridge'
import { useZoneTip } from '@r/lib/rewards'
import { usePlayAdvice } from '@r/lib/use-play-advice'

export function PlayCard({ state, unpin }: { state: AppState; unpin?: () => void }) {
  const { companion:c, following, settings, character, library } = state
  const j = settings.journey.enabled && !settings.geForceNow ? state.journey : undefined
  const reward = useZoneTip(j?.status === 'watching' && j.enteredAt ? j.zone : undefined, following?.key)
  const { variantIndex } = resolveOverlayBuildMeta(library, following, c.guideKey, c.variantName)
  const { advice, step } = usePlayAdvice(state, variantIndex, reward)
  const route = c.passiveNextSteps?.[0]
  const first = advice[0]
  function row(content: React.ReactNode, tab?: BuildSubTab) {
    const key = c.guideKey
    if (!unpin || !key || !tab) return <div className="hud-play-row">{content}</div>
    return <button className="hud-play-row" onClick={() => void poe2.invoke('openBuildSection',key,tab,variantIndex)}>{content}</button>
  }
  const target = first?.target
  return <section className="hud-card hud-play">
    <header className="hud-card-head">
      <span className="hud-card-title">{step?.name || c.variantName || 'Playing'}</span>
      <span className="hud-card-right">Lv {character.level}
        {unpin && <button className="hud-unpin-btn" aria-label="Unpin play HUD" onClick={unpin}>×</button>}
      </span>
    </header>
    {first && row(<><strong>{first.heading}</strong><small>{first.detail}</small></>,
      target === 'skills' || target === 'gear' || target === 'tree' ? target : target === 'level' ? 'skills' : undefined)}
    {route && row(<><small>{c.passivePosition?.confirmed ? 'Marked' : 'Estimated'} · Next #{route.order}</small>
      <strong>{route.name}</strong></>,'tree')}
    {!first && !route && row(c.guideKey ? 'No pending steps for this stage' : 'Follow a build in Library for live guidance.')}
  </section>
}
