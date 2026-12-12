import type { BubblePayload, SkillStep } from './poe2-types'
export interface LinkFocus {
  name: string
  fromHover?: boolean
  target?: string
  id?: string
}
export interface LinkMatch {
  group: number
  socket?: number
}
const norm = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ')

/** Only deliberate checks or visible OCR hints can redirect an open drawer. */
export function focusCandidate(payload: BubblePayload): LinkFocus | undefined {
  if (payload.source === 'paste') return
  if (payload.kind === 'inlay' && payload.source === 'hover') return { name: payload.hint.name, fromHover: true }
  if (payload.kind !== 'gem') return
  const { advice, entry } = payload
  if (advice.kind === 'uncut_gem') {
    const first = advice.uncutRecommendations?.find((r) => !r.checked)
    return first ? { name: first.name, id: first.gemId, target: first.targetSkill } : undefined
  }
  return { name: advice.kind === 'skill_gem' ? advice.skillName || entry.name : entry.name, id: advice.gemId }
}

/** Do not collapse roman tiers or re-index groups after filtering. */
export function matchLinks(step: SkillStep | undefined, focus: LinkFocus): LinkMatch[] {
  if (!step || !focus.name?.trim()) return []
  const matches: LinkMatch[] = []
  const exact: LinkMatch[] = []
  const add = (g: { id: string; name: string }, where: LinkMatch) => {
    if (focus.id && g.id === focus.id) exact.push(where)
    if (norm(g.name) === norm(focus.name)) matches.push(where)
  }
  step.groups.forEach((group, i) => {
    if (group.enabled === false || (focus.target && norm(focus.target) !== norm(group.active.name))) return
    add(group.active, { group: i })
    group.supports.forEach((sup, socket) => add(sup, { group: i, socket }))
  })
  return exact.length ? exact : matches
}

/** Ignore unrelated labels while looking around, but always respond to a copied gem. */
export function inspectLinks(step: SkillStep, focus: LinkFocus) {
  const matches = matchLinks(step, focus)
  return matches.length || !focus.fromHover ? { focus, matches } : undefined
}

export function linkProgress(step: SkillStep | undefined, isChecked: (group: number, id: string) => boolean) {
  let total = 0,
    missing = 0
  const byGroup =
    step?.groups.map((group, i) => {
      if (group.enabled === false) return 0
      total += group.supports.length
      const count = group.supports.filter((s) => !isChecked(i, s.id)).length
      missing += count
      return count
    }) ?? []
  return { total, missing, byGroup }
}
