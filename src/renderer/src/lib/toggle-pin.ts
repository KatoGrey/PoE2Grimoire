import { samePin } from '@shared/hud-pins'
import type { AppState, Pin } from '@shared/types'
import { poe2 } from './bridge'

/** Give Home and Build the same toggle behavior, including older saved pins. */
export async function toggleHudPin(state: Pick<AppState, 'pins' | 'hudOn' | 'settings'>, pin: Pin) {
  const remaining = state.pins.filter((existing) => !samePin(existing, pin))
  if (remaining.length !== state.pins.length) {
    await poe2.invoke('pins:set', remaining)
    return
  }
  await poe2.invoke('pins:add', pin)
  if (!state.hudOn) await poe2.invoke('hud:toggle')
  if (!state.settings.hud.enabled)
    await poe2.invoke('settings:patch', { hud: { ...state.settings.hud, enabled: true } })
}
