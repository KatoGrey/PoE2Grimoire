// Pure renderer UI helpers (zero React/Electron/DOM-global requirements so Vitest can test them directly).

import type { Poe2BuildSheet, SkillGroup, SkillStep } from '@shared/poe2-types'
import type { LibraryEntry } from '@shared/types'

/* ------------------------------------------------------------------ */
/* Keyboard / Focus Target Guard                                       */
/* ------------------------------------------------------------------ */

const NON_TEXT_INPUT_TYPES = new Set([
  'checkbox',
  'radio',
  'range',
  'button',
  'submit',
  'reset',
  'color',
  'file',
  'image',
  'hidden'
])

/**
 * True only for controls that genuinely require keyboard focus/text entry.
 * Excludes checkboxes, radio buttons, range sliders, and action inputs so clicking
 * or dragging them in overlay mode never steals focus/audio from Path of Exile 2.
 */
export function isEditableTarget(el: unknown): boolean {
  if (!el || typeof el !== 'object') return false
  const node = el as {
    tagName?: unknown
    type?: unknown
    disabled?: unknown
    readOnly?: unknown
    isContentEditable?: unknown
  }
  if (typeof node.tagName !== 'string') return false
  const tag = node.tagName.toUpperCase()
  if (tag === 'TEXTAREA') return node.disabled !== true && node.readOnly !== true
  if (tag === 'SELECT') return node.disabled !== true
  if (tag === 'INPUT') {
    if (node.disabled === true || node.readOnly === true) return false
    const inputType = typeof node.type === 'string' && node.type.trim() ? node.type.trim().toLowerCase() : 'text'
    return !NON_TEXT_INPUT_TYPES.has(inputType)
  }
  return node.isContentEditable === true
}

/* ------------------------------------------------------------------ */
/* Gem Check-Off Synchronization (SkillsView, PlanView, Companion)     */
/* ------------------------------------------------------------------ */

export function isGemlingAscendancy(ascendancy?: string): boolean {
  if (!ascendancy) return false
  return ascendancy.toLowerCase().replace(/[^a-z0-9]+/g, '') === 'gemlinglegionnaire'
}

export interface GemCheckRef {
  variantIndex: number
  stepIndex?: number
  groupIndex?: number
  groupId?: string
  gemId: string
}

export interface GemToggleOp {
  key: string
  checked: boolean
}

export interface SheetGemCheckStatus {
  checked: boolean
  checkedCount: number
  totalCount: number
}

/** Matches the exact candidate chain used by `gem-advisor.ts`. */
export function gemCheckCandidates(ref: GemCheckRef): string[] {
  const keys: string[] = []
  if (ref.stepIndex !== undefined && ref.groupIndex !== undefined) {
    keys.push(`${ref.variantIndex}:${ref.stepIndex}:${ref.groupIndex}:${ref.gemId}`)
    keys.push(`${ref.stepIndex}:${ref.groupIndex}:${ref.gemId}`)
  }
  if (ref.groupId) {
    keys.push(`${ref.groupId}:${ref.gemId}`)
  }
  keys.push(`${ref.variantIndex}:${ref.gemId}`)
  keys.push(ref.gemId)
  return keys
}

export function isGemChecked(
  checkedGems: Record<string, boolean> | undefined,
  ref: GemCheckRef
): boolean {
  if (!checkedGems) return false
  for (const key of gemCheckCandidates(ref)) {
    if (Object.prototype.hasOwnProperty.call(checkedGems, key)) {
      return checkedGems[key] === true
    }
  }
  return false
}

/** Collect every occurrence of `gemId` across all steps/groups in a Poe2BuildSheet. */
export function collectGemCheckRefsInSheet(sheet: Poe2BuildSheet, gemId: string): GemCheckRef[] {
  const targetLower = gemId.trim().toLowerCase()
  const refs: GemCheckRef[] = []

  for (const step of sheet.skillSteps) {
    step.groups.forEach((group, groupIndex) => {
      if (group.active.id.trim().toLowerCase() === targetLower) {
        refs.push({
          variantIndex: sheet.variantIndex,
          stepIndex: step.index,
          groupIndex,
          groupId: group.id,
          gemId: group.active.id
        })
      }
      for (const sup of group.supports) {
        if (sup.id.trim().toLowerCase() === targetLower) {
          refs.push({
            variantIndex: sheet.variantIndex,
            stepIndex: step.index,
            groupIndex,
            groupId: group.id,
            gemId: sup.id
          })
        }
      }
    })
  }

  if (refs.length === 0) {
    refs.push({ variantIndex: sheet.variantIndex, gemId })
  }
  return refs
}

/**
 * Determine whether a gem in `PlanView`'s shopping list is checked, accounting for BOTH
 * variant-level keys (`${variant}:${gemId}`) and per-group keys (`${variant}:${step}:${group}:${gemId}`)
 * such as Gemling Legionnaire duplicate supports or Live Companion check-offs.
 */
export function getSheetGemCheckStatus(
  checkedGems: Record<string, boolean> | undefined,
  sheet: Poe2BuildSheet,
  gemId: string,
  preferredStepIndex?: number
): SheetGemCheckStatus {
  const refs = collectGemCheckRefsInSheet(sheet, gemId)

  // Group occurrences by stepIndex so a gem appearing in multiple leveling steps doesn't
  // require checking every historical step separately.
  const byStep = new Map<number, GemCheckRef[]>()
  for (const r of refs) {
    const key = r.stepIndex ?? -1
    const list = byStep.get(key)
    if (list) list.push(r)
    else byStep.set(key, [r])
  }

  const evalStep = (stepRefs: GemCheckRef[]): SheetGemCheckStatus => {
    const totalCount = stepRefs.length
    const checkedCount = stepRefs.filter((r) => isGemChecked(checkedGems, r)).length
    return {
      checked: totalCount > 0 && checkedCount === totalCount,
      checkedCount,
      totalCount
    }
  }

  // If the gem exists in the player's currently active skill step, evaluate that step directly.
  if (preferredStepIndex !== undefined && byStep.has(preferredStepIndex)) {
    return evalStep(byStep.get(preferredStepIndex)!)
  }

  // Otherwise evaluate every step that uses this gem: pick the step with highest completion.
  let best: SheetGemCheckStatus = { checked: false, checkedCount: 0, totalCount: 1 }
  let hasBest = false
  for (const stepRefs of byStep.values()) {
    const st = evalStep(stepRefs)
    if (st.checked) return st
    if (!hasBest || st.checkedCount > best.checkedCount) {
      best = st
      hasBest = true
    }
  }
  return best
}

/**
 * Compute IPC toggle operations when toggling a gem from `PlanView` (shopping list).
 * - Checking sets the variant-level key so every group & step reflects checked immediately.
 * - Unchecking clears the variant-level key AND every per-group key across all steps.
 */
export function planSheetGemToggleOps(
  checkedGems: Record<string, boolean> | undefined,
  sheet: Poe2BuildSheet,
  gemId: string,
  nextChecked: boolean
): GemToggleOp[] {
  const variantKey = `${sheet.variantIndex}:${gemId}`
  if (nextChecked) {
    return [{ key: variantKey, checked: true }]
  }

  const refs = collectGemCheckRefsInSheet(sheet, gemId)
  const keysToClear = new Set<string>()
  const baseCandidates = [variantKey, gemId]
  for (const k of baseCandidates) {
    if (checkedGems?.[k] === true) keysToClear.add(k)
  }
  for (const ref of refs) {
    for (const k of gemCheckCandidates(ref)) {
      if (checkedGems?.[k] === true) keysToClear.add(k)
    }
  }
  if (keysToClear.size === 0) keysToClear.add(variantKey)

  return Array.from(keysToClear, (key) => ({ key, checked: false }))
}

/**
 * Compute IPC toggle operations when toggling a single gem occurrence in `SkillsView`.
 * Supports per-group tracking (e.g. Gemling Legionnaire duplicate supports): if a broader
 * variant-level key was previously set (e.g. from PlanView) and the player unchecks ONLY
 * one copy of a duplicated support, this clears the broad key and preserves sibling copies.
 */
export function planGroupGemToggleOps(
  checkedGems: Record<string, boolean> | undefined,
  sheet: Poe2BuildSheet,
  ref: GemCheckRef,
  nextChecked: boolean,
  perGroup = false
): GemToggleOp[] {
  const hasGroupCoords = ref.stepIndex !== undefined && ref.groupIndex !== undefined
  const groupKey = hasGroupCoords
    ? `${ref.variantIndex}:${ref.stepIndex}:${ref.groupIndex}:${ref.gemId}`
    : `${ref.variantIndex}:${ref.gemId}`
  const variantKey = `${ref.variantIndex}:${ref.gemId}`

  if (nextChecked) {
    return [{ key: perGroup && hasGroupCoords ? groupKey : variantKey, checked: true }]
  }

  const ops: GemToggleOp[] = []
  const seen = new Set<string>()
  const pushOp = (key: string, checked: boolean): void => {
    const sig = `${checked ? '1' : '0'}:${key}`
    if (seen.has(sig)) return
    seen.add(sig)
    ops.push({ key, checked })
  }

  const broadKeys = [variantKey, ref.gemId]
  const hadBroad = broadKeys.some((k) => checkedGems?.[k] === true)

  if (perGroup && hasGroupCoords) {
    // Clear this group's specific keys
    for (const k of gemCheckCandidates(ref)) {
      if (checkedGems?.[k] === true) pushOp(k, false)
    }
    // If a broad key had checked all copies in this step, preserve sibling groups explicitly.
    if (hadBroad) {
      const targetLower = ref.gemId.trim().toLowerCase()
      const step = sheet.skillSteps.find((s) => s.index === ref.stepIndex)
      if (step) {
        step.groups.forEach((g, idx) => {
          if (idx === ref.groupIndex) return
          const usesGem =
            g.active.id.trim().toLowerCase() === targetLower ||
            g.supports.some((s) => s.id.trim().toLowerCase() === targetLower)
          if (usesGem) {
            pushOp(`${ref.variantIndex}:${step.index}:${idx}:${ref.gemId}`, true)
          }
        })
      }
    }
    if (ops.length === 0) pushOp(groupKey, false)
    return ops
  }

  // Non-per-group uncheck: clear all matching candidate keys across the build so PlanView & Companion stay synced
  const matched = gemCheckCandidates(ref).filter((k) => checkedGems?.[k] === true)
  for (const r of collectGemCheckRefsInSheet(sheet, ref.gemId)) {
    for (const k of gemCheckCandidates(r)) {
      if (checkedGems?.[k] === true) pushOp(k, false)
    }
  }
  for (const k of matched) pushOp(k, false)
  if (ops.length === 0) pushOp(variantKey, false)
  return ops
}

/**
 * Overlay-safe companion to `planGroupGemToggleOps` for windows (`Companion`, `Bubble`) that hold
 * the active `SkillStep` rather than the full `Poe2BuildSheet`.
 * Uses the exact same candidate keys as `SkillsView`, `PlanView`, and `gem-advisor.ts`, and on
 * non-per-group uncheck sweeps any matching per-group keys stored for other steps in `checkedGems`.
 */
export function planStepGemToggleOps(
  checkedGems: Record<string, boolean> | undefined,
  step: SkillStep | undefined,
  ref: GemCheckRef,
  nextChecked: boolean,
  perGroup = false
): GemToggleOp[] {
  const miniSheet = {
    variantIndex: ref.variantIndex,
    skillSteps: step ? [step] : []
  } as Poe2BuildSheet

  const ops = planGroupGemToggleOps(checkedGems, miniSheet, ref, nextChecked, perGroup)
  if (nextChecked || perGroup || !checkedGems) return ops

  const seen = new Set(ops.map((o) => `${o.checked ? '1' : '0'}:${o.key}`))
  const targetLower = ref.gemId.trim().toLowerCase()
  const variantPrefix = `${ref.variantIndex}:`

  for (const [key, val] of Object.entries(checkedGems)) {
    if (val !== true) continue
    const lastColon = key.lastIndexOf(':')
    const keyGemLower = (lastColon >= 0 ? key.slice(lastColon + 1) : key).trim().toLowerCase()
    if (keyGemLower !== targetLower) continue

    // Clear keys for this variant or un-prefixed legacy/groupId keys (`step:group:activeId:gemId`);
    // never disturb another variant's 2-part (`variant:gemId`) or 4-part (`variant:step:group:gemId`) keys.
    const colonCount = key.split(':').length - 1
    const isVariantScoped =
      /^\d+:\d+:\d+:/.test(key) || (colonCount === 1 && /^\d+:/.test(key))
    if (isVariantScoped && !key.startsWith(variantPrefix)) {
      continue
    }

    const sig = `0:${key}`
    if (!seen.has(sig)) {
      seen.add(sig)
      ops.push({ key, checked: false })
    }
  }

  return ops
}

/** Resolve active variant index and ascendancy for an overlay window from AppState library metadata. */
export function resolveOverlayBuildMeta(
  library: readonly LibraryEntry[],
  following: { key: string; variant: number } | undefined,
  guideKey: string | undefined,
  variantName?: string,
  characterAscendancy?: string
): { entry?: LibraryEntry; variantIndex: number; ascendancy?: string } {
  if (!guideKey) {
    return { variantIndex: 0, ascendancy: characterAscendancy }
  }
  const entry = library.find((e) => e.key === guideKey)
  let variantIndex = entry?.variant ?? 0
  if (following?.key === guideKey) {
    variantIndex = following.variant
  } else if (entry && variantName) {
    const matched = entry.variants.find((v) => v.name === variantName)
    if (matched) variantIndex = matched.index
  }
  const variantRef = entry?.variants.find((v) => v.index === variantIndex)
  const ascendancy = variantRef?.ascendancy ?? entry?.ascendancy ?? characterAscendancy
  return { entry, variantIndex, ascendancy }
}

/** Format a signed numeric delta (e.g. +18%, -12, +4%). */
export function formatSignedDelta(value: number, suffix = ''): string {
  const rounded = Math.round(value)
  const sign = rounded > 0 ? '+' : ''
  return `${sign}${rounded}${suffix}`
}

/* ------------------------------------------------------------------ */
/* Step Selection, Duplicate Detection & Checklist Progress            */
/* ------------------------------------------------------------------ */

export function detectStepDuplicateSupports(
  groups: SkillGroup[],
  ascendancy?: string
): Record<string, { name: string; skills: string[] }> {
  const maxAllowed = isGemlingAscendancy(ascendancy) ? 2 : 1
  const usage = new Map<string, { name: string; skills: string[] }>()

  for (const group of groups) {
    if (group.enabled === false) continue
    const activeName = group.active.name.trim() || group.active.id.trim()
    if (!activeName) continue
    const seenInGroup = new Set<string>()
    for (const sup of group.supports) {
      if (sup.reusableSupport) continue
      const id = sup.id.trim().toLowerCase()
      if (!id || seenInGroup.has(id)) continue
      seenInGroup.add(id)
      let rec = usage.get(id)
      if (!rec) {
        rec = { name: sup.name, skills: [] }
        usage.set(id, rec)
      }
      if (!rec.skills.includes(activeName)) rec.skills.push(activeName)
    }
  }

  const out: Record<string, { name: string; skills: string[] }> = {}
  for (const [id, rec] of usage.entries()) {
    if (rec.skills.length > maxAllowed) out[id] = rec
  }
  return out
}

/** Count how many enabled groups in `step` use a support `gemId` (for Gemling per-group tracking). */
export function countSupportOccurrencesInStep(step: SkillStep | undefined, gemId: string): number {
  if (!step) return 0
  const target = gemId.trim().toLowerCase()
  let count = 0
  for (const g of step.groups) {
    if (g.supports.some((s) => s.id.trim().toLowerCase() === target)) count++
  }
  return count
}

export function selectSkillStepIndexForLevel(steps: SkillStep[], level: number): number {
  if (steps.length === 0) return 0
  let bestIndex = -1
  let bestMin = -Infinity
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i]
    let min = s.minLevel
    if (min === undefined) {
      const m = /\b(?:level|lvl|lv)\.?\s*(\d+)/i.exec(s.name)
      if (m) min = Number(m[1])
      else {
        const lower = s.name.toLowerCase()
        if (/\b(?:aspirational|min[\s-]?max|pinnacle|uber)\b/.test(lower)) min = 90
        else if (/\b(?:endgame|red\s*maps?|t15)\b/.test(lower)) min = 80
        else if (/\b(?:yellow\s*maps?|mid\s*maps?)\b/.test(lower)) min = 72
        else if (/\b(?:maps?|atlas)\b/.test(lower)) min = 65
        else if (/\b(?:act\s*3|ziggurat)\b/.test(lower)) min = 32
        else if (/\b(?:act\s*2|vastiri)\b/.test(lower)) min = 16
        else if (/\b(?:act\s*1|clearfell|campaign|leveling|starter)\b/.test(lower)) min = 1
      }
    }
    if (min !== undefined && min <= level && min >= bestMin) {
      bestMin = min
      bestIndex = i
    }
  }
  return bestIndex >= 0 ? bestIndex : 0
}

export function countEntryChecklist(entry: LibraryEntry, sheet?: Poe2BuildSheet | null): {
  gearChecked: number
  gearTotal: number
  gemsChecked: number
  gemsTotal: number
} {
  const variant = entry.variant
  const gearPrefix = `${variant}:`
  const gearCheckedKeys = Object.entries(entry.checkedGear ?? {}).filter(
    ([k, v]) => v === true && k.startsWith(gearPrefix)
  )

  if (sheet && sheet.key === entry.key && sheet.variantIndex === variant) {
    const gearTotal = sheet.gear.length
    const gearChecked = sheet.gear.filter((g) => entry.checkedGear?.[`${variant}:${g.slot}`] === true).length
    const uniqueGems = new Map<string, boolean>()
    const step =
      sheet.skillSteps[
        Math.min(entry.skillStep ?? sheet.skillSteps.length - 1, Math.max(0, sheet.skillSteps.length - 1))
      ]
    if (step) {
      step.groups.forEach((group, groupIndex) => {
        uniqueGems.set(
          group.active.id,
          isGemChecked(entry.checkedGems, {
            variantIndex: variant,
            stepIndex: step.index,
            groupIndex,
            groupId: group.id,
            gemId: group.active.id
          })
        )
        group.supports.forEach((sup) => {
          const prev = uniqueGems.get(sup.id) ?? false
          uniqueGems.set(
            sup.id,
            prev ||
              isGemChecked(entry.checkedGems, {
                variantIndex: variant,
                stepIndex: step.index,
                groupIndex,
                groupId: group.id,
                gemId: sup.id
              })
          )
        })
      })
    }
    const gemsTotal = uniqueGems.size
    const gemsChecked = Array.from(uniqueGems.values()).filter(Boolean).length
    return { gearChecked, gearTotal, gemsChecked, gemsTotal }
  }

  const gearChecked = gearCheckedKeys.length
  const gemsChecked = Object.values(entry.checkedGems ?? {}).filter(Boolean).length
  return {
    gearChecked,
    gearTotal: entry.hasBuild ? Math.max(gearChecked, 13) : 0,
    gemsChecked,
    gemsTotal: entry.hasBuild ? Math.max(gemsChecked, 18) : 0
  }
}
