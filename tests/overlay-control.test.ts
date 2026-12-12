import { it, expect } from 'vitest'
import { leftPlaySession, shouldShowHud } from '../src/shared/overlay-control'
const desktop = { foreground: false, ee2Foreground: false, ownForeground: false }
const game = { ...desktop, foreground: true },
  ee2 = { ...desktop, ee2Foreground: true }
it('auto-hides on leaving gameplay directly or via the price checker', () => {
  expect(leftPlaySession(game, ee2)).toBe(false)
  expect(leftPlaySession(ee2, game)).toBe(false)
  expect(leftPlaySession(ee2, desktop)).toBe(true)
  expect(leftPlaySession(game, desktop)).toBe(true)
  expect(leftPlaySession({ ...desktop, ownForeground: true }, desktop)).toBe(true)
  expect(leftPlaySession(desktop, desktop)).toBe(false)
})
it('a paused session keeps both locked and editable HUDs hidden without discarding pins', () => {
  const base = {
    paused: false,
    enabled: true,
    on: true,
    hasPins: true,
    locked: true,
    overlayOpen: false,
    playing: true
  }
  expect(shouldShowHud(base)).toBe(true)
  expect(shouldShowHud({ ...base, paused: true })).toBe(false)
  expect(shouldShowHud({ ...base, locked: false, paused: true })).toBe(false)
  expect(shouldShowHud({ ...base, overlayOpen: true })).toBe(false)
  expect(shouldShowHud({ ...base, locked: false, playing: false })).toBe(true)
  expect(shouldShowHud({ ...base, on: false })).toBe(false)
})
