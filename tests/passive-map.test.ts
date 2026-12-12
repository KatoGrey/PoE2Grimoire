import { it, expect } from 'vitest'
import { arrowPose, navigationCamera } from '@r/views/build/PassiveMap'

it('centers the destination and includes its connected source even in a compact map', () => {
  const next = { x: -102, y: 106 }
  const camera = navigationCamera(next, { x: 49, y: 16 }, 310, 112)
  expect(camera).toMatchObject(next)
  expect(90 * camera.z).toBeLessThan(56)
  expect(navigationCamera(next, undefined, 310, 112)).toMatchObject(next)
})

it('points both directions on a curved edge regardless of the source order', () => {
  const edge = { from: 3, to: 1, taken: true, curved: true, startAngle: 0, endAngle: Math.PI / 2,
    groupX: 0, groupY: 0, radius: 100 }
  const right = { x: 100, y: 0 }, bottom = { x: 0, y: 100 }
  const forward = arrowPose(edge, right, bottom)
  expect(forward.x).toBeCloseTo(70.71)
  expect(forward.y).toBeCloseTo(70.71)
  expect(forward.angle).toBeCloseTo(Math.PI * 0.75)
  expect(arrowPose(edge, bottom, right).angle).toBeCloseTo(-Math.PI / 4)
  expect(arrowPose({ ...edge, curved: false }, right, bottom)).toEqual({ x: 50, y: 50, angle: Math.PI * 0.75 })
})
