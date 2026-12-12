import { it, expect } from 'vitest'
import { composeMixedRegex, buildVendorRegexPresets, REGEX_CHIP_GROUPS } from '@shared/regex-builder'
import { solveSocketGaps } from '@shared/craft-advisor'
import { DEFAULT_CHARACTER } from '@shared/types'
import type { RuneCatalogEntry } from '@shared/reference-types'

it('keeps wildcards when customizing presets, and treats manual terms as literals', () => {
  for (const p of buildVendorRegexPresets(null)) {
    expect(composeMixedRegex(p.id==='bases'?{literalInclude:p.includeTerms}:{rawInclude:p.includeTerms,rawExclude:p.excludeTerms}).pattern).toBe(p.pattern)
  }
  const electrical = REGEX_CHIP_GROUPS.flatMap((g) => g.chips).find((chip) => chip.id === 'ex-ele-ref')!
  const result = composeMixedRegex({rawExclude:[electrical.term],literalInclude:['(test)'],literalExclude:['cold.*']})
  expect(result.pattern).toBe('"\\(test\\)" "!reflect.*elemental|cold\\.\\*"')
})

const char = { ...DEFAULT_CHARACTER, level: 75, spirit: { total: 10, reserved: 60 } }
const rune = (...stats: string[]): RuneCatalogEntry => ({
  id: 'test',
  name: 'Test',
  kind: 'Rune',
  effects: [{ slot: 'All', stats }]
})
it('rejects negative, conditional and scaled Spirit lines', () => {
  for (const fixture of [
    rune('-50 to Spirit'),
    rune('+3 to Spirit per Idol'),
    rune('+50 to Spirit', '-1 to Spirit per 2 Levels'),
    rune('When equipped +50 to Spirit')
  ]) {
    expect(solveSocketGaps(char, [fixture])).toHaveLength(0)
  }
})
it('respects the catalog limit and shows an unresolved deficit', () => {
  const limited = { ...rune('+15 to Spirit'), limit: { group: 'Test', count: 1 } }
  expect(solveSocketGaps(char, [limited])[0]).toMatchObject({ socketsNeeded: 1, remaining: 35 })
  expect(solveSocketGaps(char, [rune('+15 to Spirit')])[0]).toMatchObject({ socketsNeeded: 4, remaining: 0 })
})
it('does not prefer a conditional Spirit modifier over a smaller unconditional one', () => {
  const selected = solveSocketGaps(char, [
    rune('+50 to Spirit', '-1 to Spirit per 2 Levels'),
    rune('+15 to Spirit')
  ])[0]
  expect(selected.perSocket).toBe(15)
})
