import type { EconomyCategory } from '@shared/economy'
import type { ExchangeSeed } from '@r/components/Exchange'
import { poe2 } from './bridge'
export type MarketIntent =
  | { mode: 'exchange'; seed?: ExchangeSeed }
  | { mode: 'watch' }
  | { mode: 'prices'; type?: EconomyCategory; query?: string }
let queued: MarketIntent | undefined
export const marketEvent = 'grimoire:market'
export function pendingMarket() {
  return queued
}
export function consumeMarket() {
  queued = undefined
}
export function openMarket(intent: MarketIntent) {
  queued = intent
  window.dispatchEvent(new CustomEvent(marketEvent, { detail: intent }))
  void poe2.invoke('ui:tab', 'market')
}
