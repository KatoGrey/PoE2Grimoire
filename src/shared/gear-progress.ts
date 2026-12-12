import {
  GEAR_SLOT_KEYS,
  type GearSlotKey,
  type Poe2BuildSheet,
  type Poe2GearItem,
  type Poe2PlannerEquipmentVariantRaw,
  type Poe2PlannerItem
} from './poe2-types'
import type { LibraryEntry } from './types'

type Priority = NonNullable<Poe2PlannerEquipmentVariantRaw['priority']>[string]
type Checks = LibraryEntry['checkedGear']
type Goal = { slot: GearSlotKey | 'Jewel'; targetId?: string }

/** Empty paperdoll placeholders are not acquisition goals. */
export function hasGearTarget(item: Poe2GearItem) {
  return !!(item.name.trim() || item.baseType || item.priority.required.length || item.priority.optional.length)
}

/** Fingerprint the planner's actual requirements, independent of generated item
 * references, stage titles, icons, and the availability of localized game data. */
export function gearTargetId(raw?: Poe2PlannerItem, priority?: Priority): string {
  const input = JSON.stringify(
    [
      raw?.unique, raw?.name, raw?.base, raw?.rarity, raw?.ilvl, raw?.quality, raw?.corrupted,
      raw?.flags, raw?.sockets, raw?.socketCount, raw?.runes, raw?.anoint,
      raw?.implicits, raw?.explicits, raw?.fractured, raw?.desecrated, raw?.enchants, raw?.mods, raw?.stats,
      // Native inventory hints can describe the entire target in notes.
      raw?.notes ?? raw?.note, priority?.required ?? [], priority?.optional ?? []
    ],
    (_, value) => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) return value
      return Object.fromEntries(Object.keys(value).sort().map((k) => [k, value[k]]))
    }
  )
  let hash = 0xcbf29ce484222325n
  for (let i = 0; i < input.length; i++) {
    hash = BigInt.asUintN(64, (hash ^ BigInt(input.charCodeAt(i))) * 0x100000001b3n)
  }
  return hash.toString(16).padStart(16, '0')
}

export function gearCheckKey(variant: number, slot: GearSlotKey, target?: string) {
  return [variant, slot, ...(target === undefined ? [] : [target])].join(':')
}

function parseKey(key: string) {
  const parts = key.split(':')
  const [index, rawSlot, target] = parts
  const variant = Number(index)
  const slot = GEAR_SLOT_KEYS.find((s) => s === rawSlot)
  if (!slot || String(variant) !== index || !Number.isSafeInteger(variant) || variant < 0) return
  if (parts.length > 3 || (target !== undefined && !/^[a-f0-9]{16}$/.test(target))) return
  return { variant, slot, target }
}

export function readGearChecks(value: unknown): Checks {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {}
  const checks: Checks = {}
  const exact = new Set<string>()
  for (const [key, on] of Object.entries(value)) {
    const parsed = parseKey(key)
    if (on !== true || !parsed) continue
    checks[key] = true
    if (parsed.target) exact.add(gearCheckKey(parsed.variant, parsed.slot))
  }
  // A mixed backup must never broaden a precise completion to every level.
  for (const slot of exact) delete checks[slot]
  return checks
}

export function gearChecked(entry: Pick<LibraryEntry, 'checkedGear'> | undefined, variant: number, item?: Goal) {
  if (!entry || !item || item.slot === 'Jewel') return false
  const { slot, targetId } = item
  const checks = entry.checkedGear
  return checks?.[gearCheckKey(variant, slot, targetId)] === true ||
    checks?.[gearCheckKey(variant, slot)] === true
}

export function setGearCheck(checks: Checks, variant: number, slot: GearSlotKey, checked: boolean, target?: string) {
  const key = gearCheckKey(variant, slot, target)
  if (!parseKey(key) || typeof checked !== 'boolean') return checks
  const next = { ...checks }
  delete next[gearCheckKey(variant, slot)]
  if (checked) next[key] = true
  else delete next[key]
  return next
}

/** Bind each old slot-only completion to the saved character's current target.
 * Keep unavailable records until a matching sheet can actually be resolved. */
export function migrateGearEntry(
  entry: LibraryEntry,
  resolve: (key: string, variant: number) => Poe2BuildSheet | null
): LibraryEntry {
  const sheets = new Map<number, Poe2BuildSheet | null>()
  let checks = entry.checkedGear
  for (const key of Object.keys(checks)) {
    const parsed = parseKey(key)
    if (!parsed || parsed.target || !entry.variants.some((v) => v.index === parsed.variant)) continue
    const { variant, slot } = parsed
    if (!sheets.has(variant)) sheets.set(variant, resolve(entry.key, variant))
    const sheet = sheets.get(variant)
    if (!sheet || sheet.key !== entry.key || sheet.variantIndex !== variant) continue
    const item = sheet.gear.find((item) => item.slot === slot)
    if (item?.targetId) checks = setGearCheck(checks, variant, slot, true, item.targetId)
  }
  return checks === entry.checkedGear ? entry : { ...entry, checkedGear: checks }
}
