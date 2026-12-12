import type { SkillStep, Poe2PlannerVariant } from './poe2-types'
import { parseMaxrollPoe2Url } from './maxroll-url'

export function parseStepLevelRange(
  name: string,
  explicitMin?: number,
  explicitMax?: number
): { minLevel?: number; maxLevel?: number } {
  let minLevel = explicitMin
  let maxLevel = explicitMax

  if (minLevel === undefined) {
    const rangeMatch = /\b(?:level|lvl|lv)\.?\s*(\d+)\s*(?:-|–|—|to)\s*(\d+)\b/i.exec(name)
    if (rangeMatch) {
      minLevel = Number(rangeMatch[1])
      if (maxLevel === undefined) maxLevel = Number(rangeMatch[2])
    } else {
      const plusMatch = /\b(?:level|lvl|lv)\.?\s*(\d+)\s*\+/i.exec(name)
      if (plusMatch) {
        minLevel = Number(plusMatch[1])
      } else {
        const singleMatch = /\b(?:level|lvl|lv)\.?\s*(\d+)\b/i.exec(name)
        if (singleMatch) {
          minLevel = Number(singleMatch[1])
        } else {
          const bareRange = /^\s*(\d+)\s*(?:-|–|—|to)\s*(\d+)\b/i.exec(name)
          if (bareRange) {
            minLevel = Number(bareRange[1])
            if (maxLevel === undefined) maxLevel = Number(bareRange[2])
          } else {
            const barePlus = /^\s*(\d+)\s*\+/i.exec(name)
            if (barePlus) {
              minLevel = Number(barePlus[1])
            } else {
              const lower = name.toLowerCase()
              if (/\b(?:aspirational|min[\s-]?max|pinnacle|uber)\b/.test(lower)) minLevel = 90
              else if (/\b(?:endgame|red\s*maps?|t15)\b/.test(lower)) minLevel = 80
              else if (/\b(?:yellow\s*maps?|mid\s*maps?|midgame)\b/.test(lower)) minLevel = 72
              else if (/\b(?:early\s*maps?|white\s*maps?|maps?|atlas)\b/.test(lower)) minLevel = 65
              else if (/\b(?:cruel\s*act\s*3|act\s*6|interlude)\b/.test(lower)) minLevel = 58
              else if (/\b(?:cruel\s*act\s*2|act\s*5)\b/.test(lower)) minLevel = 52
              else if (/\b(?:cruel\s*act\s*1|act\s*4)\b/.test(lower)) minLevel = 45
              else if (/\b(?:act\s*3|ziggurat)\b/.test(lower)) minLevel = 32
              else if (/\b(?:act\s*2|vastiri)\b/.test(lower)) minLevel = 16
              else if (/\b(?:act\s*1|clearfell|campaign|leveling|starter|league\s*start)\b/.test(lower)) {
                minLevel = 1
              }
            }
          }
        }
      }
    }
  }

  const out: { minLevel?: number; maxLevel?: number } = {}
  if (minLevel !== undefined && Number.isFinite(minLevel)) out.minLevel = minLevel
  if (maxLevel !== undefined && Number.isFinite(maxLevel)) out.maxLevel = maxLevel
  return out
}

/**
 * Pick the highest skill step whose inferred or explicit `minLevel` is <= `level`.
 * Returns `0` when `steps` is empty, `level` is undefined, or `level` is below all steps.
 */
export function selectSkillStepForLevel(steps: SkillStep[], level: number | undefined): number {
  if (steps.length === 0 || level === undefined || !Number.isFinite(level)) return 0

  let bestIndex = -1
  let bestMin = -Infinity

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]
    const parsed = parseStepLevelRange(step.name, step.minLevel, step.maxLevel)
    const min = parsed.minLevel
    if (min !== undefined && min <= level && min >= bestMin) {
      bestMin = min
      bestIndex = i
    }
  }

  return bestIndex >= 0 ? bestIndex : 0
}

type Stage = { name?: string; buildMetadata?: unknown; minLevel?: unknown; maxLevel?: unknown }
export function stageLevels(s: Stage) {
  const m = (s.buildMetadata && typeof s.buildMetadata === 'object' ? s.buildMetadata : {}) as Stage
  const level = (v: unknown) =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100 ? Math.max(1, v) : undefined
  return { min: level(m.minLevel) ?? level(s.minLevel), max: level(m.maxLevel) ?? level(s.maxLevel) }
}
export function stageAtLevel(stages: Stage[], level: number | undefined, active = 0) {
  const fallback = stages[active] ? active : 0
  if (!level || stages.length < 2) return fallback
  const ranges = stages.map((s) => {
    const meta = stageLevels(s)
    return parseStepLevelRange(s.name || '', meta.min, meta.max)
  })
  // Unlabelled alternatives are not a progression. Keep the author's active loadout.
  if (!ranges.some((r, i) => i > 0 && r.minLevel !== undefined)) return fallback
  const starts = ranges.map((r, i) => r.minLevel ?? (!i ? 1 : undefined))
  if (starts.some((v, i) => v === undefined || (i > 0 && v < (starts[i - 1] ?? 0)))) return fallback
  let index = 0
  for (let i = 1; i < starts.length; i++) if (starts[i]! <= level && starts[i] !== starts[i - 1]) index = i
  return starts[fallback] === starts[index] ? fallback : index
}
export function forLevel(p: Poe2PlannerVariant, level?: number) {
  if (!level) return p
  const choose = <T extends { variants?: Stage[]; active?: unknown }>(v: T | undefined) =>
    !v?.variants?.length ? v : { ...v, active: stageAtLevel(v.variants, level, Number(v.active)) }
  return { ...p, equipment: choose(p.equipment), passives: choose(p.passives) }
}
export function nextMilestone(steps: SkillStep[], level: number) {
  return steps
    .filter((s) => s.minLevel !== undefined && s.minLevel > level)
    .sort((a, b) => a.minLevel! - b.minLevel!)[0]
}
export function passiveStepAt(steps: { cumulativePoints: number }[], level: number, bonus = 0) {
  const budget = Math.max(0, level - 1 + bonus)
  let index: number | undefined
  for (let i = 0; i < steps.length; i++) {
    if (steps[i].cumulativePoints > budget) break
    index = i
  }
  return index
}
export function levelSection<T extends { title: string }>(toc: T[], level: number) {
  let best: T | undefined,
    highest = -1
  for (const row of toc) {
    const { minLevel, maxLevel } = parseStepLevelRange(row.title)
    if (minLevel !== undefined && minLevel <= level && minLevel > highest && level <= (maxLevel ?? 100)) {
      best = row
      highest = minLevel
    }
  }
  return best
}
export function progressionChanges(before: SkillStep, after: SkillStep): string[] {
  const old = before.groups.filter((g) => g.enabled !== false)
  const changes: string[] = []
  for (const current of after.groups.filter((g) => g.enabled !== false)) {
    const index = old.findIndex((g) => g.active.id === current.active.id)
    if (index < 0) {
      changes.push('Add ' + current.active.name)
      continue
    }
    const prev = old.splice(index, 1)[0]
    const diff = [
      ...current.supports.filter((g) => !prev.supports.some((x) => x.id === g.id)).map((g) => '+ ' + g.name),
      ...prev.supports.filter((g) => !current.supports.some((x) => x.id === g.id)).map((g) => '− ' + g.name)
    ]
    if (diff.length) changes.push(current.active.name + ' · ' + diff.join(', '))
  }
  return [...changes, ...old.map((g) => 'Remove ' + g.active.name)]
}

export function plannerLink(raw: string) {
  const input = raw.trim()
  if (/^[a-z0-9]{8}(?:#[1-9]\d{0,2})?$/i.test(input)) return 'https://maxroll.gg/poe2/planner/' + input
  const match =
    /(?:^|[\s(\[<])((?:https?:\/\/)?(?:www\.)?maxroll\.gg\/poe2\/(?:planner|build-guides)\/[a-z0-9_-]+(?:#[1-9]\d{0,2})?)(?=$|[\s\])>.,!?])/i.exec(
      input
    )
  if (!match) return
  const url = match[1].replace(/^(?:https?:\/\/)?/i, 'https://')
  const p = parseMaxrollPoe2Url(url)
  if (p && p.kind !== 'other') return url
}
