import type { GemRef, Poe2BuildSheet, Poe2GearItem } from './poe2-types'
import type { Pin } from './types'

type VariantPin = Extract<Pin, { variant: number }>
type BuildPin = VariantPin | Extract<Pin, { kind: 'mynotes' }>

/** Keep the original Build view identifiers. Older Home IDs lack a variant. */
export function buildPin(kind: BuildPin['kind'], guideKey: string, variant: number): BuildPin {
  if (kind === 'mynotes') return { id: 'notes:' + guideKey, kind, guideKey }
  return { id: kind + ':' + guideKey + ':' + variant, kind, guideKey, variant }
}

export function samePin(a: Pin, b: Pin): boolean {
  if ('variant' in a && 'variant' in b) {
    if (a.kind !== b.kind || a.guideKey !== b.guideKey || a.variant !== b.variant) return false
    return a.kind !== 'skills' || b.kind !== 'skills' || a.stepIndex === b.stepIndex
  }
  if (a.kind === 'mynotes' && b.kind === 'mynotes') return a.guideKey === b.guideKey
  return a.id === b.id
}

export function upsertPin(pins: readonly Pin[], pin: Pin): Pin[] {
  // Collapse old duplicates before the main process applies the pin limit.
  return distinctPins([...pins, pin])
}

/** Show each card at its last pinned position without rewriting saved pins on load. */
export function distinctPins(pins: readonly Pin[]): Pin[] {
  return pins.filter((pin, index) => !pins.some((other, j) => j > index && samePin(other, pin)))
}

export interface HudBuildSheet
  extends Pick<
    Poe2BuildSheet,
    'key' | 'title' | 'variantIndex' | 'variantName' | 'skillSteps' | 'questRewards'
  > {
  gear: Array<Pick<Poe2GearItem, 'slot' | 'slotLabel' | 'name' | 'rarity' | 'targetId'> & { priorities: string[] }>
}

function hudGem({ id, name, kind, attribute, icon }: GemRef): GemRef {
  return { id, name, kind, attribute, icon }
}

/** One cached main-process lookup per requested pair. Do not send planner
 * notes, passive trees or other unpinned content with each HUD refresh. */
export function pinnedBuildSheets(
  pins: readonly Pin[],
  resolve: (key: string, variant: number) => Poe2BuildSheet | null
): HudBuildSheet[] {
  const requests = new Map<string, { key: string; variant: number; kinds: Set<VariantPin['kind']> }>()
  for (const pin of pins) {
    if (!('variant' in pin) || !pin.guideKey || !Number.isSafeInteger(pin.variant) || pin.variant < 0)
      continue
    const { guideKey: key, variant } = pin
    const id = key + ':' + variant
    const prior = requests.get(id)
    if (prior) prior.kinds.add(pin.kind)
    else requests.set(id, { key, variant, kinds: new Set([pin.kind]) })
  }
  const result: HudBuildSheet[] = []
  for (const { key, variant, kinds } of requests.values()) {
    const sheet = resolve(key, variant)
    // buildPoe2Sheet can fall back to a default variant when a guide changes.
    if (!sheet || sheet.key !== key || sheet.variantIndex !== variant || !sheet.variants.some(v=>v.index===variant)) continue
    result.push({
      key,
      title: sheet.title,
      variantIndex: variant,
      variantName: sheet.variantName,
      gear: kinds.has('gear')
        ? sheet.gear
            // Match the named equipment targets shown on Home, skipping empty slots.
            .filter((item) => item.name.trim() && item.itemId)
            .map(({ slot, slotLabel, name, rarity, priority, targetId }) => ({
              slot,
              targetId,
              slotLabel,
              name,
              rarity,
              priorities: priority.required.slice(0, 2).map((p) => p.label)
            }))
        : [],
      // Keep disabled groups in place. Checklist keys include the original index.
      skillSteps: kinds.has('skills')
        ? sheet.skillSteps.map((step) => ({
            ...step,
            groups: step.groups.map(({ id, enabled, weaponSet, active, supports }) => ({
              id,
              enabled,
              weaponSet,
              active: hudGem(active),
              supports: supports.map(hudGem)
            }))
          }))
        : [],
      questRewards: kinds.has('quests') ? sheet.questRewards : []
    })
  }
  return result
}
