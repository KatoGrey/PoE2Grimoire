import type { AppState } from '@shared/types'
import type { CampaignReward } from '@shared/journey'
import type { Poe2GearItem, SkillStep } from '@shared/poe2-types'
import { equippedStats, missingLinks, rankNeeds } from '@shared/my-exile'
import { isGemChecked } from './ui-helpers'
import { useSocketLimits } from './skill-preferences'

/** Home can also suggest a later stage or unchecked gear from the full sheet.
 * The HUD uses the same priorities without fetching an entire guide on every update. */
export function usePlayAdvice(state: AppState, variant: number, reward?: CampaignReward, next?: SkillStep, targets: Poe2GearItem[] = []) {
  const { character, companion } = state
  const step = companion.skillStep
  const { limits } = useSocketLimits(companion.guideKey, variant, step)
  const needs = missingLinks(step, limits, (i,gemId) => isGemChecked(companion.checkedGems, {
    variantIndex:variant, stepIndex:step?.index, groupIndex:i, groupId:step?.groups[i].id, gemId
  }), character.level)
  const journey = state.settings.geForceNow || !state.settings.journey.enabled ? undefined : state.journey
  const stats = character.playerStats ?? {}
  const gear = equippedStats(character.equipped)
  const target = targets.find(t => !character.equipped[t.slot]) ?? targets[0]
  const advice = rankNeeds({
    stats, requirements:gear.requirements, level:character.level, needs, next, reward,
    recentLevel:journey?.status === 'watching' ? journey.level : undefined,
    refund:companion.passiveRefunds?.join(' · '),
    spirit:step ? { ...character.spirit, required:step.totalSpirit, manual:!!character.spirit.manual } : undefined,
    gear:target ? { slot:target.slotLabel, target:target.name || target.baseType || 'Guide priorities' } : undefined
  })
  return { advice, gear, journey, stats, step }
}
