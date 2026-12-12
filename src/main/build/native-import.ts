import { createHash } from 'node:crypto'
import { parseMaxrollPoe2Url } from '@shared/maxroll-url'
import { GEAR_SLOT_KEYS, GEAR_SLOT_LABELS } from '@shared/poe2-types'
import type {
  GearSlotKey,
  PassiveAllocationRaw,
  Poe2PlannerItem,
  Poe2PlannerPassiveVariantRaw,
  Poe2PlannerVariant
} from '@shared/poe2-types'
import type { GuideDoc } from '@shared/types'
import {
  getAscendancy,
  nativeLocations,
  nativePassiveNodes,
  parseNativePlan,
  type NativeBuild
} from './native-planner'

type Passive = Exclude<NonNullable<NativeBuild['passives']>[number], string>
type Skill = Exclude<NonNullable<NativeBuild['skills']>[number], string>
type Hint = NonNullable<NativeBuild['inventory_slots']>[number]
type Band = { minLevel: number; maxLevel: number }
type Obj = Record<string, unknown>
const object = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {})

// GGG markup is display-only. Preserve the verbatim text in nativeCode.
function plain(value?: string): string {
  return (value ?? '')
    .replace(
      /<(?:[rbiusml]|red|orange|yellow|green|blue|indigo|violet|black|white|grey|bronze|silver|gold|unique|rgb\([\d, ]+\))>\{/gi,
      ''
    )
    .replace(/}/g, '')
    .replace(/\r\n?/g, '\n')
    .trim()
}

function bounds(value: Passive['level_interval'], parent?: Band): Band {
  const [min, max = 100] = Array.isArray(value) ? value : [value ?? 1, 100]
  return { minLevel: Math.max(min, parent?.minLevel ?? 1), maxLevel: Math.min(max, parent?.maxLevel ?? 100) }
}

// An expired recommendation must be removed even if the next one starts several levels later.
// Include empty bands because the sheet normally carries its last step forward indefinitely.
function bands(rows: Band[]): Band[] {
  if (!rows.length) return []
  const changes = new Set([1, 101])
  for (const { minLevel, maxLevel } of rows) {
    if (minLevel > maxLevel) continue
    changes.add(minLevel)
    changes.add(maxLevel + 1)
  }
  const starts = [...changes].sort((a, b) => a - b)
  return starts.slice(0, -1).map((minLevel, i) => ({ minLevel, maxLevel: starts[i + 1] - 1 }))
}

function at(row: Band, level: number): boolean {
  return level >= row.minLevel && level <= row.maxLevel
}

function stage({ minLevel, maxLevel }: Band) {
  return { name: 'Level ' + minLevel + (maxLevel === minLevel ? '' : '–' + maxLevel), minLevel, maxLevel }
}

/** Invert the same passive_tree node keys consumed by buildPassiveTreeView. Never use
 * a display name, the Atlas, the PassiveSkills table row index or a guessed coordinate. */
function passiveIndex(tree: unknown): Map<string, number | null> {
  const result = new Map<string, number | null>()
  for (const [id, skill] of nativePassiveNodes(tree)) {
    const previous = result.get(skill)
    result.set(skill, previous === undefined || previous === id ? id : null)
  }
  return result
}

function attribute(skill: Obj, text: string): 'str' | 'dex' | 'int' | undefined {
  if (skill.variant_type !== 'GenericAttribute') return
  // A "Next node" tooltip can mention an attribute belonging to another node.
  const choice =
    /^(?:Choose |Option:\s*)(Strength|Dexterity|Intelligence)\s*$/im.exec(text) ??
    /^(Strength|Dexterity|Intelligence)(?: \+5)? is recommended\b/im.exec(text)
  const name = choice?.[1].toLowerCase()
  if (name === 'strength') return 'str'
  if (name === 'dexterity') return 'dex'
  if (name === 'intelligence') return 'int'
}

function importPassives(build: NativeBuild, tree: unknown, warnings: string[]) {
  const source = build.passives ?? []
  const index = source.length ? passiveIndex(tree) : new Map<string, number>()
  const skills = object(object(tree).passive_skills)
  const ascendancies = new Set<string>()
  let inactive = 0
  const rows = source.flatMap((raw) => {
    const p: Passive = typeof raw === 'string' ? { id: raw } : raw
    const span = bounds(p.level_interval)
    if (span.minLevel > span.maxLevel) {
      inactive++
      return []
    }
    const id = index.get(p.id)
    if (id == null) return []
    const skill = object(skills[p.id])
    if (skill.is_just_icon) return []
    if (typeof skill.ascendancy === 'string') ascendancies.add(skill.ascendancy)
    return [
      {
        ...span,
        id,
        set: p.weapon_set,
        choice: attribute(skill, plain(p.additional_text))
      }
    ]
  })
  if (inactive) warnings.push('Some passive entries have no playable levels and were skipped.')
  const unresolved = source.length - inactive - rows.length
  if (unresolved && !rows.length) {
    warnings.push('No passives matched the local tree. Refresh tree data and re-import to restore them.')
  } else if (unresolved) {
    warnings.push(unresolved + ' native passive entries lack a unique match in the local tree.')
  }
  const conflicts = new Set<number>()
  const variants: Poe2PlannerPassiveVariantRaw[] = bands(rows).map((band) => {
    const history: PassiveAllocationRaw[] = []
    const attributes: NonNullable<Poe2PlannerPassiveVariantRaw['attributes']> = {}
    const seen = new Set<number>()
    // Preserve array order. Numbers in hover prose often restart for each weapon set.
    for (const row of rows) {
      if (!at(row, band.minLevel)) continue
      if (seen.has(row.id)) {
        conflicts.add(row.id)
        continue
      }
      seen.add(row.id)
      history.push(row.set ? { id: row.id, set: row.set } : row.id)
      if (row.choice) attributes[row.id] = row.choice
    }
    return { ...stage(band), history, attributes }
  })
  if (conflicts.size) warnings.push('Overlapping passive entries use the first occurrence for each level.')
  const declared = getAscendancy(build.ascendancy)
  const inferred = ascendancies.size === 1 ? getAscendancy([...ascendancies][0]) : undefined
  if (ascendancies.size > 1 || (declared && inferred && declared.id !== inferred.id)) {
    warnings.push(
      'Passive metadata indicates conflicting ascendancies. Check the tree against the source build.'
    )
  }
  const asc = build.ascendancy ? declared : inferred
  return { variants, mappedPassives: rows.length, asc }
}

function importSkills(build: NativeBuild) {
  const rows = (build.skills ?? []).map((raw) => {
    const gem: Skill = typeof raw === 'string' ? { id: raw } : raw
    const span = bounds(gem.level_interval)
    const supports = (gem.support_skills ?? []).map((rawSupport) => {
      const sup = typeof rawSupport === 'string' ? { id: rawSupport } : rawSupport
      return { ...bounds(sup.level_interval, span), id: sup.id, note: plain(sup.additional_text) }
    })
    const note = plain(gem.additional_text)
    const primary = note.split(/^Alternate setup$/im, 1)[0]
    const set = /^Weapon set ([12])$/im.exec(primary)?.[1]
    const weaponSet: 1 | 2 | 'both' = set === '1' ? 1 : set === '2' ? 2 : 'both'
    return { ...span, id: gem.id, supports, note, weaponSet }
  })
  const stages = bands(rows.flatMap((row) => [row, ...row.supports]))
  // Level changes can multiply the serialized data by up to 100. Bound the expanded
  // profile as well as the input size already checked by the native parser.
  let expanded = 0
  return stages.map((band) => {
    const skills = rows
      .filter((row) => at(row, band.minLevel))
      .map((row) => {
        const linked = row.supports.filter((s) => at(s, band.minLevel))
        const gems = [row.id, ...linked.map((s) => s.id)]
        const note = [row.note, ...linked.map((s) => s.note)].filter(Boolean).join('\n')
        expanded += note.length + gems.reduce((n, id) => n + id.length, 0)
        if (expanded > 4 * 1024 * 1024) throw new Error('Too many linked skills across native level ranges.')
        return { gems, weaponSet: row.weaponSet, note: note || undefined }
      })
    return { ...stage(band), skills }
  })
}

function gearSlot(hint: Hint): GearSlotKey | undefined {
  if (hint.slot_y) return
  const x = hint.slot_x ?? 0
  return GEAR_SLOT_KEYS.find((slot) => {
    const [id, column = 0] = nativeLocations[slot]
    // Some community exporters address charms as the last three cells of Flask1.
    return column === x && (id === hint.inventory_id || (id === 'Trinket1' && hint.inventory_id === 'Flask1'))
  })
}

function importGear(build: NativeBuild, warnings: string[]) {
  const items: Record<string, Poe2PlannerItem> = {}
  const source = build.inventory_slots ?? []
  const rows = source.flatMap((hint, i) => {
    const slot = gearSlot(hint)
    if (!slot) return []
    const id = 'hint-' + i
    const notes = plain(hint.additional_text)
    const name = hint.unique_name || notes.split('\n')[0].slice(0, 120) || GEAR_SLOT_LABELS[slot]
    // Inventory entries are hints. Do not manufacture rolled stats or item levels.
    items[id] = { name, unique: hint.unique_name, notes }
    return [{ ...bounds(hint.level_interval), slot, id }]
  })
  if (rows.length < source.length) warnings.push('Some inventory hints have no matching Grimoire slot.')
  let overlap = false
  const variants = bands(rows).map((band) => {
    const refs: Record<string, string> = {}
    for (const row of rows) {
      if (!at(row, band.minLevel)) continue
      if (refs[row.slot]) overlap = true
      else refs[row.slot] = row.id
    }
    return { ...stage(band), items: refs }
  })
  if (overlap) warnings.push('Overlapping inventory hints use the first item in each slot for that level.')
  return { items, variants }
}

export interface NativeImport {
  doc: GuideDoc
  warnings: string[]
  mappedPassives: number
}

export function importNativePlan(code: string, tree: unknown, capturedAt = Date.now()): NativeImport {
  const plan = parseNativePlan(code)
  const build = JSON.parse(plan.code) as NativeBuild
  const warnings = [...plan.warnings]
  const { variants: trees, mappedPassives, asc } = importPassives(build, tree, warnings)
  const steps = importSkills(build)
  const gear = importGear(build, warnings)
  const hasSkills = steps.some((s) => s.skills.length)
  const hasGear = gear.variants.some((v) => Object.keys(v.items).length)
  if (!mappedPassives && !hasSkills && !hasGear) {
    throw new Error(
      plan.passives
        ? 'No usable passives matched the local tree. Check the level ranges and refresh Maxroll tree data.'
        : 'No usable skills or equipment slots matched this build.'
    )
  }
  const className = asc?.className
  const ascendancy = asc?.name ?? plan.ascendancy
  const variant: Poe2PlannerVariant = {
    name: 'Native build',
    class: asc?.classId,
    ascendancy: asc?.id ?? build.ascendancy,
    notes: { summary: plain(build.description) },
    passives: { variants: trees, active: Math.max(0, trees.length - 1) },
    skills: { steps },
    equipment: { variants: gear.variants, active: Math.max(0, gear.variants.length - 1) }
  }
  const link = parseMaxrollPoe2Url(build.link ?? '')
  const key = 'native:' + createHash('sha256').update(plan.code).digest('hex').slice(0, 24)
  const doc: GuideDoc = {
    key,
    source: 'import',
    capturedAt,
    nativeCode: code,
    defaultVariant: 0,
    title: plan.name,
    author: plan.author,
    className,
    ascendancy,
    tags: ['Native build'],
    toc: [],
    url: link && link.kind !== 'other' ? build.link! : '',
    profile: {
      // A native build has no remote planner ID. Its link is optional attribution only.
      id: '',
      name: plan.name,
      class: className,
      ascendancy,
      data: { profiles: [variant], items: gear.items }
    }
  }
  return { doc, warnings, mappedPassives }
}
