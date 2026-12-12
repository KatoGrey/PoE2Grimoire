import { appendFile, mkdtemp, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { JourneyTracker } from '../src/main/live/journey'
import { formatElapsed, rewardsForZone } from '@shared/journey'
import { getBridge } from '@r/lib/bridge'
import { Journey } from '@r/views/Journey'

const line = (body: string, kind = 'INFO') =>
  '2026/12/11 15:00:00 5130 abc123 [' + kind + ' Client 42] ' + body + '\r\n'
const scene = (zone: string) => line('[SCENE] Set Source [' + zone + ']')
const death = line(': Player_Example has been slain.')
const level = line(': Player_Example (Witch) is now level 12')
const wait = (check: () => void) => vi.waitFor(check, { timeout: 4500, interval: 30 })

let tracker: JourneyTracker
let directory: string
let path: string
beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'grimoire-journey-'))
  path = join(directory, 'Client.txt')
  tracker = new JourneyTracker(() => {})
})
afterEach(async () => {
  tracker.stop()
  await rm(directory, { recursive: true, force: true, maxRetries: 2 })
})

async function begin(history = '') {
  await writeFile(path, history)
  tracker.start(path)
  await wait(() => expect(tracker.snapshot().status).toBe('watching'))
}

it('seeds only context from a bounded tail, ignoring earlier clients, old deaths and visits', async () => {
  await begin(
    'x'.repeat(350_000) +
      '\n' +
      level +
      scene('Old') +
      line('[STARTUP] Boot') +
      line('Generating level 11 area "G1_7" with seed 456', 'DEBUG') +
      scene('(null)') +
      scene('Freythorn') +
      scene('Act 1') +
      death
  )
  expect(tracker.snapshot()).toMatchObject({ zone: 'Freythorn', areaLevel: 11, deaths: 0, visits: 0, recent: [] })
  expect(tracker.snapshot().startedAt).toBeUndefined()
  expect(tracker.snapshot().level).toBeUndefined()
})

it('accepts only system lines, handles split writes and keeps names and chat out of state', async () => {
  await begin()
  await appendFile(
    path,
    scene('Clearfell') +
      line('@From Player_Example: You have entered Secret.') +
      line(': Player_Example: Friend has been slain.') +
      line('#test: [SCENE] Set Source [Secret]') +
      line(': Fake (Witch) is now level 999') +
      death +
      level.slice(0, -3)
  )
  await wait(() => expect(tracker.snapshot().deaths).toBe(1))
  expect(tracker.snapshot().level).toBeUndefined()
  await appendFile(
    path,
    level.slice(-3) +
      line(': You have entered The Hunting Grounds.') +
      scene('The Hunting Grounds') +
      scene('(loading)')
  )
  await wait(() => expect(tracker.snapshot().level).toBe(12))
  expect(tracker.snapshot()).toMatchObject({
    visits: 2,
    zone: 'The Hunting Grounds',
    deaths: 1,
    zoneDeaths: 0,
    recent: [{ zone: 'Clearfell', deaths: 1, durationMs: expect.any(Number) }]
  })
  expect(JSON.stringify(tracker.snapshot())).not.toMatch(/Player_Example|Secret|Fake|Friend/)
})

it('keeps separate same-zone instances, avoids replay on repeated starts, and resets a run', async () => {
  await begin()
  const instance = line('Generating level 11 area "G1_7" with seed 2', 'DEBUG')
  await appendFile(path, instance + scene('Freythorn') + death + instance + scene('Freythorn') + level)
  await wait(() => expect(tracker.snapshot().visits).toBe(2))
  tracker.start(path)
  expect(tracker.snapshot()).toMatchObject({ level: 12, areaLevel: 11, deaths: 1, zoneDeaths: 0 })
  tracker.reset()
  expect(tracker.snapshot()).toMatchObject({ visits: 0, deaths: 0, level: 12, zone: 'Freythorn', recent: [] })
  expect(tracker.snapshot().startedAt).toBeGreaterThan(0)
  await appendFile(path, scene('Keth'))
  await wait(() => expect(tracker.snapshot().zone).toBe('Keth'))
  expect(tracker.snapshot()).toMatchObject({ deaths: 0, visits: 1, recent: [] })
})

it('recovers after truncation and replacement without replaying historical deaths', async () => {
  await begin(scene('Freythorn') + death.repeat(5))
  await writeFile(path, scene('Keth'))
  await wait(() => expect(tracker.snapshot().zone).toBe('Keth'))
  await rename(path, join(directory, 'previous.txt'))
  await writeFile(path, scene('Deshar') + death.repeat(4))
  await wait(() => expect(tracker.snapshot().zone).toBe('Deshar'))
  await appendFile(path, scene('Aggorat') + death)
  await wait(() => expect(tracker.snapshot().zone).toBe('Aggorat'))
  expect(tracker.snapshot().deaths).toBe(1)
})

it('recovers a missing file and drops all context on stop, including pending reads', async () => {
  tracker.start(path)
  await wait(() => expect(tracker.snapshot().status).toBe('missing'))
  await writeFile(path, scene('Keth'))
  await wait(() => expect(tracker.snapshot().zone).toBe('Keth'))
  tracker.stop()
  tracker.start(path)
  tracker.stop()
  await new Promise((resolve) => setTimeout(resolve, 40))
  expect(tracker.snapshot().status).toBe('off')
  expect(tracker.snapshot().zone).toBeUndefined()
})

it('refuses paths other than a local Client.txt', async () => {
  const other = join(directory, 'other.txt')
  await writeFile(other, scene('Keth'))
  tracker.start(other)
  await wait(() => expect(tracker.snapshot().status).toBe('error'))
  expect(tracker.snapshot().zone).toBeUndefined()
})

it('keeps HUD removal available offline and surfaces rewards for the current area first', async () => {
  const state = await getBridge().invoke('state:get')
  const offline = renderToStaticMarkup(
    createElement(Journey, {
      state: { ...state, pins: [{ id: 'live-journey', kind: 'journey' }] }
    })
  )
  expect(offline).toContain('Unpin from HUD')
  expect(offline).not.toContain('Use level')
  await begin(scene('Clearfell'))
  const previous = renderToStaticMarkup(
    createElement(Journey, {
      state: {
        ...state,
        settings: { ...state.settings, journey: { enabled: true, path } },
        journey: tracker.snapshot()
      }
    })
  )
  expect(previous).toContain('Last recorded zone')
  expect(previous).not.toContain('Here ·')
  await appendFile(path, scene('The Grand Arena'))
  await wait(() => expect(tracker.snapshot().zone).toBe('The Grand Arena'))
  const active = renderToStaticMarkup(
    createElement(Journey, {
      state: {
        ...state,
        settings: { ...state.settings, journey: { enabled: true, path } },
        journey: tracker.snapshot()
      }
    })
  )
  expect(active).toContain('Defeat Thrax')
  expect(active.indexOf('Defeat Thrax')).toBeLessThan(active.indexOf('Defeat Beira'))
})

it('matches exact zones independent of articles and quote forms, with no town false positives', () => {
  expect(rewardsForZone('The Hunting Grounds')).toMatchObject([
    { act: 1, reward: expect.stringContaining('Weapon Set') }
  ])
  expect(rewardsForZone('Jiquani’s Machinarium')).toMatchObject([
    { act: 3, reward: expect.stringContaining('Fire') }
  ])
  expect(rewardsForZone('The Cisterns')).toMatchObject([{ act: 5, reward: expect.stringContaining('Life') }])
  expect(rewardsForZone('Clearfell Encampment')).toEqual([])
  expect(rewardsForZone(undefined)).toEqual([])
  expect(formatElapsed(3659999)).toBe('1:00:59')
  expect(formatElapsed(-2000)).toBe('0:00')
})
