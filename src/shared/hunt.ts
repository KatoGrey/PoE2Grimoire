import { GEAR_SLOT_KEYS, type GearSlotKey, type PriorityStat } from './poe2-types'
import type { Settings } from './types'

export const GOALS_PER_SLOT = 3
export const MAX_GOAL = 99_999

// Labels double as the input to the item's precise stat matcher. Never use a
// player-supplied label or a template that falls back to keyword matching.
export const HUNT_LABELS = {
  life: 'Maximum life',
  mana: 'Maximum mana',
  spirit: 'Spirit',
  attack: 'Attack speed',
  cast: 'Cast speed',
  movement: 'Movement speed',
  spell: 'Spell damage',
  fire: 'Fire resistance',
  cold: 'Cold resistance',
  lightning: 'Lightning resistance',
  chaos: 'Chaos resistance',
  strength: 'Strength',
  dexterity: 'Dexterity',
  intelligence: 'Intelligence',
  skills: 'Level of all skills',
  spellSkills: 'Level of all spell skills',
  meleeSkills: 'Level of all melee skills',
  projectileSkills: 'Level of all projectile skills',
  minionSkills: 'Level of all minion skills',
  lightningSpellSkills: 'Level of all lightning spell skills',
  fireSpellSkills: 'Level of all fire spell skills',
  coldSpellSkills: 'Level of all cold spell skills',
  chaosSpellSkills: 'Level of all chaos spell skills',
  physicalSpellSkills: 'Level of all physical spell skills',
  armour: 'Total armour',
  evasion: 'Total evasion',
  energyShield: 'Total energy shield',
  block: 'Block chance',
  dps: 'Weapon DPS',
  pdps: 'Physical DPS',
  edps: 'Elemental DPS',
  chaosDps: 'Chaos DPS'
} as const

export type HuntMetric = keyof typeof HUNT_LABELS

export interface HuntTarget {
  key: string
  /** A guide can replace its linked planner and reuse every variant index. */
  plannerId?: string
  variant: number
  slot: GearSlotKey
}

export interface HuntGoal extends HuntTarget {
  metric: HuntMetric
  min: number
}

/** One slot per edit so a delayed settings update cannot restore another slot. */
export interface HuntPatch extends HuntTarget {
  goals: Pick<HuntGoal, 'metric' | 'min'>[]
}

const propertyKeys: Partial<Record<HuntMetric, string>> = {
  armour: 'filters.armour_filters.ar',
  evasion: 'filters.armour_filters.ev',
  energyShield: 'filters.armour_filters.es',
  block: 'filters.armour_filters.block',
  dps: 'filters.weapon_filters.dps',
  pdps: 'filters.weapon_filters.pdps',
  edps: 'filters.weapon_filters.edps'
}

/** Only offer final item properties where the item can display them. */
export function supportsHuntMetric(slot: GearSlotKey, metric: HuntMetric): boolean {
  const offhand = slot === 'Offhand' || slot === 'Offhand2'
  switch (metric) {
    case 'block':
      return offhand
    case 'armour': case 'evasion': case 'energyShield':
      return offhand || slot === 'Helm' || slot === 'BodyArmour' || slot === 'Gloves' || slot === 'Boots'
    case 'dps': case 'edps': case 'pdps': case 'chaosDps':
      return offhand || slot === 'Weapon' || slot === 'Weapon2'
    default:
      return true
  }
}

function validTarget({ key, plannerId, variant, slot }: HuntTarget): boolean {
  return typeof key === 'string' && /^(?:guide|planner|pob2|native):[a-z0-9_-]{1,512}$/i.test(key)
    && (plannerId === undefined || (typeof plannerId === 'string' && /^[a-z0-9_-]{1,512}$/i.test(plannerId)))
    && Number.isSafeInteger(variant) && variant >= 0 && GEAR_SLOT_KEYS.includes(slot)
}

/** Rebuild the local list from known fields, preserving the player's order. */
export function normalizeHunt(raw: unknown): HuntGoal[] {
  if (!Array.isArray(raw)) return []
  const goals: HuntGoal[] = []
  const seen = new Map<string, Set<HuntMetric>>()
  for (const row of raw) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) continue
    if (!validTarget(row)) continue
    const { key, plannerId, variant, slot, metric, min } = row
    if (typeof metric !== 'string' || !Object.hasOwn(HUNT_LABELS, metric)) continue
    if (!Number.isInteger(min) || min < 1 || min > MAX_GOAL) continue

    const stat = metric as HuntMetric
    if (!supportsHuntMetric(slot, stat)) continue
    const id = `${key}:${plannerId ?? ''}:${variant}:${slot}`
    const used = seen.get(id) ?? new Set<HuntMetric>()
    if (used.size >= GOALS_PER_SLOT || used.has(stat)) continue
    used.add(stat)
    seen.set(id, used)
    goals.push({ key, ...(plannerId && { plannerId }), variant, slot, metric: stat, min })
  }
  return goals
}

function sameSlot(goal: HuntGoal, target: HuntTarget): boolean {
  return goal.key === target.key && goal.plannerId === target.plannerId
    && goal.variant === target.variant && goal.slot === target.slot
}

/** An empty list resets just this slot, including when the guide has no item there. */
export function setSlotGoals(
  settings: Settings,
  target: HuntTarget,
  goals: readonly Pick<HuntGoal, 'metric' | 'min'>[]
): HuntGoal[] {
  if (!target || !validTarget(target) || !Array.isArray(goals) || goals.length > GOALS_PER_SLOT) {
    throw new Error('Invalid personal gear goal target or list')
  }
  const next = normalizeHunt(goals.map(goal => ({ ...target, metric: goal?.metric, min: goal?.min })))
  // Disk loading can salvage individual rows. An invalid edit must never
  // partially replace a slot or turn into a reset.
  if (next.length !== goals.length) throw new Error('Invalid personal gear goal')
  const others = (settings.hunt ?? []).filter(goal => !sameSlot(goal, target))
  return [...others, ...next]
}

/** Personal goals are measured independently, never merged into a guide's priorities. */
export function huntPriorities(
  settings: Settings,
  key: string,
  variant: number,
  slot: GearSlotKey,
  plannerId?: string
): PriorityStat[] {
  if (!Array.isArray(settings.hunt)) return []
  const target = { key, plannerId, variant, slot }
  const goals = settings.hunt.filter(goal => goal && sameSlot(goal, target))
  return normalizeHunt(goals).map(({ metric, min }, index) => ({
    id: `hunt:${metric}`,
    label: HUNT_LABELS[metric],
    min,
    rank: index + 1,
    required: false,
    ...(propertyKeys[metric] && { statKey: propertyKeys[metric] })
  }))
}
