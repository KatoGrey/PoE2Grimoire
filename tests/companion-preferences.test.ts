import { expect, it } from 'vitest'
import { normalizeSettings, patchSettings } from '../src/main/settings'
import { fit, locate } from '../src/renderer/src/views/build/PassiveMap'
import type { PassiveNodeView } from '@shared/poe2-types'
it('requires an explicit choice for new key bindings and cloud sessions', () => {
  const prior = normalizeSettings({
    inlay: { hover: true, league: 'Standard', delay: 350 },
    geForceNow: 'true'
  })
  expect(prior.geForceNow).toBe(false)
  expect(prior.inlay).toMatchObject({ hover: true, smartHover: false, altInspect: false })
  const enabled = patchSettings(prior, {
    geForceNow: true,
    inlay: { ...prior.inlay, smartHover: true, altInspect: true }
  })
  const next = patchSettings(enabled, { geForceNow: false })
  expect(next.inlay).toMatchObject({
    hover: true,
    smartHover: true,
    altInspect: true,
    league: 'Standard',
    delay: 350
  })
  expect(next.geForceNow).toBe(false)
})
it('fits both endpoints of a route and selects the same node across viewports', () => {
  const points: PassiveNodeView[] = [
    { id: 1, x: -1045, y: -355, name: 'One', stats: [], taken: true, kind: 'small' },
    { id: 2, x: 430, y: 80, name: 'Two', stats: [], taken: true, kind: 'notable' }
  ]
  for (const [w, h] of [
    [300, 150],
    [440, 600],
    [2529, 970]
  ]) {
    const cam = fit(points, w, h)
    for (const n of points) {
      const dx = (n.x - cam.x) * cam.z,
        dy = (n.y - cam.y) * cam.z
      expect(Math.abs(dx)).toBeLessThan(w / 2)
      expect(Math.abs(dy)).toBeLessThan(h / 2)
      expect(locate(points, cam, dx, dy)?.id).toBe(n.id)
    }
    expect(locate(points, cam, 0, 0)).toBeUndefined()
  }
})
