import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, it, expect } from 'vitest'
import { FieldCard, GoalMeters } from '@r/components/FieldCard'
import { practiceHint } from '../src/main/live/field-samples'

describe('player-facing inspection', () => {
  it('shows a deficit, progress, estimate and copy path without scoring the drop', () => {
    const hint = practiceHint('gloves', false)
    const markup = renderToStaticMarkup(createElement(FieldCard, { hint }))
    expect(markup).toMatch(/8 short/)
    expect(markup).toMatch(/Melee skills/)
    expect(markup).toContain('Ctrl+C')
    expect(markup).toContain('Screen estimate')
    expect(markup).not.toMatch(/OCR|upgrade|sell|sidegrade/i)
  })
  it('distinguishes a partial stream read from an unmet goal and omits copy instructions', () => {
    const markup = renderToStaticMarkup(createElement(FieldCard, { hint: practiceHint('partial', true) }))
    expect(markup).toContain('Not read')
    expect(markup).not.toContain('Ctrl+C')
    expect(markup).not.toContain('30 short')
  })
  it('shows a plausible local DPS measurement and names the item used for comparison', () => {
    const hint = practiceHint('weapon', false)
    expect(hint.field?.rows.find(r => r.label === 'Weapon DPS')).toMatchObject({ value: 135, delta: 15 })
    const markup = renderToStaticMarkup(createElement(FieldCard, { hint }))
    expect(markup).toContain('Weapon DPS')
    expect(markup).toContain(hint.field?.compared)
  })
  it('caps goal progress and never renders an unmeasured roll as a zero', () => {
    const markup = renderToStaticMarkup(createElement(GoalMeters, { goals: [
      { label: 'Maximum life', value: 220, min: 30, met: true }, { label: 'Strength', min: 10, met: false }
    ] }))
    expect(markup).toContain('width:100%')
    expect(markup).not.toMatch(/10 short|0 \/ 10/)
  })
})
it('keeps values visible but avoids sending players to a disabled clipboard watcher', () => {
  const hint = practiceHint('gloves', false)
  hint.field!.canCopy = false
  const markup = renderToStaticMarkup(createElement(FieldCard, { hint }))
  expect(markup).not.toContain('Ctrl+C')
  expect(markup).toContain('Trade')
  expect(markup).toContain('Accuracy')
})
