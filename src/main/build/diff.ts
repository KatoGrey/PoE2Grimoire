// Pure variant-to-variant diff engine for PoE 2 build sheets.
// Zero Electron or Node runtime imports so it can be shared and tested anywhere.

import {
  GEAR_SLOT_KEYS,
  GEAR_SLOT_LABELS,
  type GearSlotKey,
  type Poe2BuildSheet,
  type Poe2GearItem,
  type SkillGroup,
  type VariantDiff
} from '@shared/poe2-types'

function hasEquippedItem(item: Poe2GearItem | undefined): boolean {
  return Boolean(item && (item.name.trim() !== '' || (item.baseType && item.baseType.trim() !== '')))
}

function itemDisplayName(item: Poe2GearItem | undefined): string | undefined {
  if (!hasEquippedItem(item)) return undefined
  return item!.name.trim() || item!.baseType?.trim() || undefined
}

function prioritySignature(item: Poe2GearItem | undefined): string {
  if (!item) return ''
  const req = item.priority.required.map((p) => `R:${p.id}:${p.min ?? ''}:${p.label}`).join('|')
  const opt = item.priority.optional.map((p) => `O:${p.id}:${p.min ?? ''}:${p.label}`).join('|')
  return `${req}||${opt}`
}

function formatPrioritySummary(item: Poe2GearItem | undefined): string | undefined {
  if (!item) return undefined
  const labels = [...item.priority.required, ...item.priority.optional].map((p) => p.label)
  if (labels.length === 0) return undefined
  return `Priority: ${labels.slice(0, 3).join(', ')}`
}

function runeSignature(item: Poe2GearItem | undefined): string {
  if (!item || item.runes.length === 0) return ''
  return item.runes.map((r) => r.name.trim().toLowerCase()).join('|')
}

function activeSkillGroups(sheet: Poe2BuildSheet): SkillGroup[] {
  if (sheet.skillSteps.length === 0) return []
  const finalStep = sheet.skillSteps[sheet.skillSteps.length - 1]
  return finalStep.groups.filter((g) => g.enabled !== false)
}

function indexSkillGroups(groups: SkillGroup[]): Map<string, { name: string; supports: Map<string, string> }> {
  const map = new Map<string, { name: string; supports: Map<string, string> }>()
  for (const group of groups) {
    const name = group.active.name.trim() || group.active.id.trim()
    if (!name) continue
    const key = name.toLowerCase()
    let entry = map.get(key)
    if (!entry) {
      entry = { name, supports: new Map<string, string>() }
      map.set(key, entry)
    }
    for (const sup of group.supports) {
      const supName = sup.name.trim() || sup.id.trim()
      if (!supName) continue
      const supKey = supName.toLowerCase()
      if (!entry.supports.has(supKey)) {
        entry.supports.set(supKey, supName)
      }
    }
  }
  return map
}

function notableSet(sheet: Poe2BuildSheet): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const name of [...sheet.passivesSummary.keystones, ...sheet.passivesSummary.notables]) {
    if (!seen.has(name)) {
      seen.add(name)
      out.push(name)
    }
  }
  return out
}

/**
 * Compute gear, priority, skill, support gem, passive node, and notable/keystone differences
 * between two normalized `Poe2BuildSheet` variants.
 */
export function diffVariants(
  a: Poe2BuildSheet,
  b: Poe2BuildSheet,
  opts?: { passivesA?: number[]; passivesB?: number[] }
): VariantDiff {
  const gearBySlotA = new Map<GearSlotKey, Poe2GearItem>(a.gear.map((g) => [g.slot, g]))
  const gearBySlotB = new Map<GearSlotKey, Poe2GearItem>(b.gear.map((g) => [g.slot, g]))

  const gearChanged: VariantDiff['gearChanged'] = []

  for (const slot of GEAR_SLOT_KEYS) {
    const itemA = gearBySlotA.get(slot)
    const itemB = gearBySlotB.get(slot)
    const nameA = itemDisplayName(itemA)
    const nameB = itemDisplayName(itemB)
    const anointA = itemA?.anoint?.passiveName
    const anointB = itemB?.anoint?.passiveName
    const runesA = runeSignature(itemA)
    const runesB = runeSignature(itemB)
    const priSigA = prioritySignature(itemA)
    const priSigB = prioritySignature(itemB)

    const itemIdentityChanged =
      nameA !== nameB ||
      (itemA?.baseType ?? '') !== (itemB?.baseType ?? '') ||
      (nameA !== undefined && itemA?.rarity !== itemB?.rarity) ||
      anointA !== anointB ||
      runesA !== runesB

    if (itemIdentityChanged) {
      let from = nameA
      let to = nameB

      if (from && to && from === to) {
        if (anointA !== anointB) {
          from = `${from} (Anoint: ${anointA ?? 'None'})`
          to = `${to} (Anoint: ${anointB ?? 'None'})`
        } else if (runesA !== runesB) {
          const rA = itemA!.runes.map((r) => r.name).join(', ') || 'No Runes'
          const rB = itemB!.runes.map((r) => r.name).join(', ') || 'No Runes'
          from = `${from} (${rA})`
          to = `${to} (${rB})`
        } else {
          from = `${from} (${itemA?.baseType ?? itemA?.rarity})`
          to = `${to} (${itemB?.baseType ?? itemB?.rarity})`
        }
      }

      const entry: VariantDiff['gearChanged'][number] = {
        slot,
        slotLabel: GEAR_SLOT_LABELS[slot]
      }
      if (from !== undefined) entry.from = from
      if (to !== undefined) entry.to = to
      gearChanged.push(entry)
    } else if (priSigA !== priSigB) {
      const priA = formatPrioritySummary(itemA)
      const priB = formatPrioritySummary(itemB)
      const from = nameA && priA ? `${nameA} (${priA})` : priA ?? nameA
      const to = nameB && priB ? `${nameB} (${priB})` : priB ?? nameB

      const entry: VariantDiff['gearChanged'][number] = {
        slot,
        slotLabel: GEAR_SLOT_LABELS[slot]
      }
      if (from !== undefined) entry.from = from
      if (to !== undefined) entry.to = to
      gearChanged.push(entry)
    }
  }

  // Skills & Support Gems diff (final/active step)
  const skillsA = indexSkillGroups(activeSkillGroups(a))
  const skillsB = indexSkillGroups(activeSkillGroups(b))

  const skillsAdded: string[] = []
  const skillsRemoved: string[] = []
  const supportsAdded: Array<{ skill: string; support: string }> = []
  const supportsRemoved: Array<{ skill: string; support: string }> = []

  for (const [key, entryB] of skillsB.entries()) {
    if (!skillsA.has(key)) {
      skillsAdded.push(entryB.name)
    }
  }
  for (const [key, entryA] of skillsA.entries()) {
    const entryB = skillsB.get(key)
    if (!entryB) {
      skillsRemoved.push(entryA.name)
      continue
    }
    for (const [supKey, supName] of entryB.supports.entries()) {
      if (!entryA.supports.has(supKey)) {
        supportsAdded.push({ skill: entryB.name, support: supName })
      }
    }
    for (const [supKey, supName] of entryA.supports.entries()) {
      if (!entryB.supports.has(supKey)) {
        supportsRemoved.push({ skill: entryA.name, support: supName })
      }
    }
  }

  // Passive node IDs diff
  const idsA = opts?.passivesA ?? a.passivesSummary.allocatedIds ?? []
  const idsB = opts?.passivesB ?? b.passivesSummary.allocatedIds ?? []
  const setA = new Set(idsA)
  const setB = new Set(idsB)

  const passivesAdded: number[] = []
  const seenAdded = new Set<number>()
  for (const id of idsB) {
    if (!setA.has(id) && !seenAdded.has(id)) {
      seenAdded.add(id)
      passivesAdded.push(id)
    }
  }

  const passivesRemoved: number[] = []
  const seenRemoved = new Set<number>()
  for (const id of idsA) {
    if (!setB.has(id) && !seenRemoved.has(id)) {
      seenRemoved.add(id)
      passivesRemoved.push(id)
    }
  }

  // Notables & Keystones diff
  const notA = notableSet(a)
  const notB = notableSet(b)
  const notSetA = new Set(notA)
  const notSetB = new Set(notB)
  const notablesAdded = notB.filter((n) => !notSetA.has(n))
  const notablesRemoved = notA.filter((n) => !notSetB.has(n))

  return {
    fromName: a.variantName,
    toName: b.variantName,
    fromIndex: a.variantIndex,
    toIndex: b.variantIndex,
    gearChanged,
    skillsAdded,
    skillsRemoved,
    supportsAdded,
    supportsRemoved,
    passivesAdded,
    passivesRemoved,
    notablesAdded,
    notablesRemoved
  }
}
