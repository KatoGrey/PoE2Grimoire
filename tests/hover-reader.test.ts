import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { Inlays } from '../src/main/live/inlays'
import { HoverReader } from '../src/main/live/reader'
import { GameDataStore } from '../src/main/gamedata/store'
import { normalizeSettings } from '../src/main/settings'
import type { CompanionState } from '../src/shared/poe2-types'

const env = vi.hoisted(() => ({ pointer: { x: 450, y: 400 }, spawn: vi.fn() }))
vi.mock('node:child_process', () => ({ spawn: env.spawn }))
vi.mock('electron', () => ({
  screen: {
    getCursorScreenPoint: () => ({ ...env.pointer }),
    dipToScreenRect: (_: unknown, rect: unknown) => rect,
    screenToDipRect: (_: unknown, rect: unknown) => rect
  }
}))

it('reads once per inspection press, drops outdated OCR and stops when disabled', async () => {
  vi.useFakeTimers()
  const input = new PassThrough(),
    output = new PassThrough(),
    kill = vi.fn()
  const child = Object.assign(new EventEmitter(), {
    stdin: input,
    stdout: output,
    stderr: new PassThrough(),
    kill
  })
  env.spawn.mockReturnValue(child)
  const show = vi.fn(),
    hide = vi.fn()
  let foreground = false
  let pressed = false
  const state = {
    skillStep: {
      name: 'Act 2',
      groups: [{ active: { name: 'Viper Strike' }, supports: [{ name: 'Vampirism' }] }]
    }
  } as unknown as CompanionState
  const runner = new Inlays('fixture', new GameDataStore('unused'), {
    game: () => ({ x: 0, y: 0, width: 1600, height: 900 }),
    available: () => foreground,
    inspectHeld: () => pressed,
    cloud: () => false,
    hwnd: () => 1n,
    keys: () => ({ skills: false, cancel: false }),
    avoid: () => [],
    current: () => null,
    build: () => ({ state, gear: [] }),
    show,
    hide,
    changed: () => {}
  })
  const options = normalizeSettings({ inlay: { hover: true, prices: false, delay: 400 } }).inlay
  const lines = JSON.stringify([{ text: 'VIPER STRIKE', x: 254, y: 220, width: 152, height: 18 }]) + '\n'
  try {
    runner.configure(options, 'Standard')
    await vi.advanceTimersByTimeAsync(1200)
    expect(env.spawn).not.toHaveBeenCalled()
    foreground = true
    await vi.advanceTimersByTimeAsync(3000)
    expect(env.spawn).not.toHaveBeenCalled()
    pressed = true
    await vi.advanceTimersByTimeAsync(500)
    expect(input.read().toString()).toBe('viewport 0 0 1600 900 0\n')
    env.pointer.x += 100
    output.write(lines)
    expect(show).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(4000)
    expect(input.read()).toBeNull()
    pressed = false
    await vi.advanceTimersByTimeAsync(150)
    pressed = true
    await vi.advanceTimersByTimeAsync(500)
    expect(input.read().toString()).toBe('viewport 0 0 1600 900 0\n')
    output.write(lines)
    expect(show).toHaveBeenCalledTimes(1)
    expect(show.mock.calls[0][2].links[0]).toMatchObject({ name: 'Vampirism', socket: 1 })
    env.pointer = { x: 290, y: 228 }
    await vi.advanceTimersByTimeAsync(50)
    expect(show).toHaveBeenCalledTimes(2)
    expect(show.mock.calls[1][2].name).toBe('Viper Strike')
    expect(input.read()).toBeNull()
    pressed = false
    await vi.advanceTimersByTimeAsync(40)
    pressed = true
    await vi.advanceTimersByTimeAsync(40)
    expect(input.read().toString()).toMatch(/^viewport/)
    output.write('[]\n')
    expect(runner.status.lastRead).toMatchObject({stream:false, matched:false, message:'No readable text'})
    hide.mockClear()
    foreground = false
    await vi.advanceTimersByTimeAsync(100)
    expect(hide).toHaveBeenCalled()
    runner.configure({ ...options, hover: false }, 'Standard')
    expect(kill).toHaveBeenCalledOnce()
    expect(runner.status.reader).toBe('Off')
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    runner.stop()
    vi.useRealTimers()
  }
})

it('prices a stacked label under a stationary pointer and retains its count on cached hover', async () => {
  vi.useFakeTimers()
  const input = new PassThrough()
  const output = new PassThrough()
  env.spawn.mockReturnValue(
    Object.assign(new EventEmitter(), {
      stdin: input,
      stdout: output,
      stderr: new PassThrough(),
      kill: vi.fn()
    })
  )
  const show = vi.fn()
  const data = new GameDataStore('unused')
  vi.spyOn(data, 'get').mockReturnValue({ items: { belt: { name: 'Leather Belt', item_class: 'Belts' } } })
  let held = false
  const runner = new Inlays('fixture', data, {
    game: () => ({ x: 0, y: 0, width: 1600, height: 900 }),
    available: () => true,
    inspectHeld: () => held,
    cloud: () => true,
    hwnd: () => 37n,
    keys: () => ({ skills: false, cancel: false }),
    avoid: () => [],
    current: () => null,
    build: () => ({ state: {} as CompanionState, gear: [] }),
    show,
    hide: vi.fn(),
    changed: vi.fn()
  })
  vi.spyOn(runner.market, 'leagues').mockResolvedValue(['Standard'])
  vi.spyOn(runner.market, 'load').mockImplementation(async (_, category) => {
    const value = { unit: 'exalted', low: 5, high: 5 }
    if (category === 'Currency') return new Map([['divineorb', { ...value, name: 'Divine Orb' }]])
    if (category === 'UniqueWeapons') return new Map([['widowhail', { ...value, name: 'Widowhail' }]])
    return new Map()
  })
  try {
    env.pointer = { x: 450, y: 400 }
    runner.configure(normalizeSettings({ inlay: { hover: true } }).inlay, 'Standard')
    await vi.advanceTimersByTimeAsync(925)
    held = true
    await vi.advanceTimersByTimeAsync(40)
    expect(input.read()?.toString()).toBe('stream 37 viewport 0 0 1600 900 0\n')
    output.write(
      JSON.stringify([
        { x: 80, y: 210, width: 100, height: 18, text: 'Widowhail' },
        { x: 410, y: 394, width: 140, height: 7, text: '12x Divine Orb' },
        { x: 520, y: 520, width: 125, height: 19, text: 'Leather Belt' }
      ]) + '\n'
    )
    expect(show).toHaveBeenCalledTimes(1)
    expect(show.mock.calls[0][2].name).toBe('Divine Orb')
    expect(show.mock.calls[0].slice(3)).toEqual(['Currency', 12])
    // A base with no matching build target cannot produce an inlay.
    expect(runner.status.reader).toBe('Hover · 2 labels')
    expect(runner.status.lastRead).toMatchObject({stream:true, matched:true, message:'Matched · 2 labels'})
    expect(show.mock.calls[0][2].readQuality).toMatch(/OCR/)
    held = false
    env.pointer.x += 300
    await vi.advanceTimersByTimeAsync(40)
    env.pointer.x -= 300
    await vi.advanceTimersByTimeAsync(40)
    expect(show).toHaveBeenCalledTimes(2)
    expect(show.mock.calls[1].slice(3)).toEqual(['Currency', 12])
    expect(show.mock.calls[1][2].readQuality).toContain('Cached')
    expect(input.read()).toBeNull()
  } finally {
    runner.stop()
    vi.useRealTimers()
  }
})

it('reads stats with an unranked target and replaces the same base when only the roll changes', async () => {
  vi.useFakeTimers()
  const input = new PassThrough(), output = new PassThrough(), show = vi.fn()
  env.spawn.mockReturnValue(Object.assign(new EventEmitter(), {
    stdin: input, stdout: output, stderr: new PassThrough(), kill: vi.fn()
  }))
  const data = new GameDataStore('unused')
  vi.spyOn(data, 'get').mockReturnValue({ items: {
    gloves: { name: 'Torn Gloves', item_class: 'Gloves' },
    boots: { name: 'Rawhide Boots', item_class: 'Boots' }
  } })
  let held = false
  const runner = new Inlays('fixture', data, {
    game: () => ({ x: 0, y: 0, width: 1600, height: 900 }),
    available: () => true, inspectHeld: () => held, cloud: () => false,
    hwnd: () => 10n, keys: () => ({ skills: false, cancel: false }), avoid: () => [],
    current: () => show.mock.calls.length ? {
      id: 'old', at: 0, side: 'right', kind: 'inlay', source: 'hover', hint: show.mock.lastCall![2]
    } : null,
    build: () => ({
      state: {} as CompanionState,
      gear: [{ name: 'Vaal Mitts', slot: 'Gloves', slotLabel: 'Gloves', rarity: 'rare', enchants: [],
        implicits: [], explicits: [], sockets: 0, runes: [], priority: { required: [], optional: [] } }]
    }),
    show, hide: vi.fn(), changed: () => {}
  })
  try {
    runner.configure(normalizeSettings({ inlay: { hover: true, prices: false } }).inlay, 'Standard')
    env.pointer = { x: 450, y: 400 }
    for (const value of [22, 55]) {
      held = false
      await vi.advanceTimersByTimeAsync(500)
      held = true
      await vi.advanceTimersByTimeAsync(100)
      expect(input.read()?.toString()).toContain('viewport')
      output.write(JSON.stringify([
        { x: 395, y: 390, width: 110, height: 20, text: 'Torn Gloves' },
        { x: 350, y: 450, width: 200, height: 20, text: '+' + value + ' to maximum Life' },
        { x: 350, y: 505, width: 200, height: 20, text: value === 22 ? 'Rawhide Boots' : 'Agile Rawhide Boots of the Fox' },
        { x: 350, y: 565, width: 200, height: 20, text: '+35 to maximum Life' }
      ]) + '\n')
      const hint = show.mock.lastCall?.[2]
      expect(hint.field?.rows).toEqual([expect.objectContaining({ label: 'Maximum life', value })])
      expect(hint.readQuality).toBeUndefined()
    }
    expect(show).toHaveBeenCalledTimes(2)
  } finally {
    runner.stop()
    vi.useRealTimers()
  }
})

describe('Hands-free auto smart hover (dwell mode)', () => {
  function setupDwell(opts?: { enabled?: boolean; dwellMs?: number; busy?: boolean; cloud?: boolean; cloudBrowser?: boolean; hwnd?: bigint }) {
    vi.useFakeTimers()
    env.spawn.mockReset()
    const input = new PassThrough()
    const output = new PassThrough()
    const kill = vi.fn()
    const child = Object.assign(new EventEmitter(), {
      stdin: input,
      stdout: output,
      stderr: new PassThrough(),
      kill
    })
    env.spawn.mockReturnValue(child)
    const state = {
      pointer: { x: 500, y: 400 } as { x: number; y: number } | undefined,
      game: { x: 0, y: 0, width: 1600, height: 900 } as { x: number; y: number; width: number; height: number } | undefined,
      enabled: opts?.enabled ?? true,
      dwellMs: opts?.dwellMs ?? 260,
      busy: opts?.busy ?? false,
      cloud: opts?.cloud ?? false,
      cloudBrowser: opts?.cloudBrowser ?? false,
      hwnd: opts?.hwnd ?? 0n,
      keys: { skills: false, passives: false, cancel: false, inspect: false, modified: false, inspectBlocked: false }
    }
    const accept = vi.fn()
    const hide = vi.fn()
    const status = vi.fn()
    const reader = new HoverReader(
      'fixture',
      () => false,
      () => (state.pointer ? { ...state.pointer } : undefined),
      hide,
      accept,
      status,
      {
        game: () => state.game,
        keys: () => state.keys,
        cloud: () => state.cloud,
        cloudBrowser: () => state.cloudBrowser,
        hwnd: () => state.hwnd,
        toDip: (r) => r,
        toPhysical: (r) => r,
        known: () => false
      },
      () => ({ enabled: state.enabled, dwellMs: state.dwellMs, busy: state.busy })
    )
    reader.start()
    return {
      state,
      reader,
      accept,
      hide,
      status,
      child,
      readCmd: () => input.read()?.toString(),
      respond: (lines: unknown[]) => output.write(JSON.stringify(lines) + '\n')
    }
  }

  it('retires idle OCR without re-reading the item or latching a failure', () => {
    const h = setupDwell()
    try {
      vi.advanceTimersByTime(320)
      expect(h.readCmd()).toBe('read\n')
      h.respond([])
      vi.advanceTimersByTime(30000)
      expect(h.child.kill).not.toHaveBeenCalled()
      vi.advanceTimersByTime(65000)
      expect(h.child.kill).toHaveBeenCalledOnce()
      expect(env.spawn).toHaveBeenCalledTimes(1)
      h.state.pointer = { x: 620, y: 505 }
      vi.advanceTimersByTime(440)
      expect(env.spawn).toHaveBeenCalledTimes(2)
      expect(h.status).not.toHaveBeenCalledWith(expect.stringContaining('unavailable'))
    } finally { h.reader.stop() }
  })

  it('triggers one cursor-local read after dwelling >= dwellMs and never loops at the same spot', async () => {
    const h = setupDwell({ dwellMs: 260 })
    try {
      expect(h.status).toHaveBeenCalledWith('Auto hover · Ready')
      // Before dwellMs elapses, no spawn or read
      await vi.advanceTimersByTimeAsync(220)
      expect(env.spawn).not.toHaveBeenCalled()

      // Small jitter <= 6px keeps dwell timer running and triggers at >= 260ms
      h.state.pointer = { x: 503, y: 402 }
      await vi.advanceTimersByTimeAsync(80)
      expect(env.spawn).toHaveBeenCalledTimes(1)
      expect(h.readCmd()).toBe('read\n')

      // Respond with tooltip text
      h.respond([{ text: 'Divine Orb', x: 460, y: 360, width: 120, height: 18 }])
      expect(h.accept).toHaveBeenCalledTimes(1)

      // Staying at same spot (or jittering <= 14px) must NEVER re-scan in a loop
      await vi.advanceTimersByTimeAsync(3000)
      expect(h.readCmd()).toBeUndefined()
      h.state.pointer = { x: 506, y: 404 }
      await vi.advanceTimersByTimeAsync(1000)
      expect(h.readCmd()).toBeUndefined()
    } finally {
      h.reader.stop()
      vi.useRealTimers()
    }
  })

  it('hides immediately on moving > 8px from anchor and re-triggers after moving > 14px away', async () => {
    const h = setupDwell({ dwellMs: 260 })
    try {
      await vi.advanceTimersByTimeAsync(300)
      expect(h.readCmd()).toBe('read\n')
      h.respond([{ text: 'Divine Orb', x: 460, y: 360, width: 120, height: 18 }])
      expect(h.accept).toHaveBeenCalledTimes(1)

      // Move 10px (> 8px, <= 14px): hides card immediately, does NOT re-scan yet
      h.hide.mockClear()
      h.state.pointer = { x: 510, y: 400 }
      await vi.advanceTimersByTimeAsync(40)
      expect(h.hide).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(600)
      expect(h.readCmd()).toBeUndefined()

      // Move > 14px away from lastDwellAnchor (500, 400) -> (540, 400) and dwell
      h.state.pointer = { x: 540, y: 400 }
      await vi.advanceTimersByTimeAsync(300)
      expect(h.readCmd()).toBe('read\n')
      h.respond([{ text: 'Chaos Orb', x: 500, y: 360, width: 120, height: 18 }])
      expect(h.accept).toHaveBeenCalledTimes(2)
    } finally {
      h.reader.stop()
      vi.useRealTimers()
    }
  })

  it('skips dwell while mouse button / modifier is busy and resumes cleanly once idle', async () => {
    const h = setupDwell({ dwellMs: 260, busy: true })
    try {
      await vi.advanceTimersByTimeAsync(1000)
      expect(env.spawn).not.toHaveBeenCalled()

      // Release mouse/modifier -> begins settling from now, not earlier
      h.state.busy = false
      await vi.advanceTimersByTimeAsync(200)
      expect(env.spawn).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(120)
      expect(h.readCmd()).toBe('read\n')
    } finally {
      h.reader.stop()
      vi.useRealTimers()
    }
  })

  it('keeps manual-only mode identical to v0.5.0 when autoHover is disabled', async () => {
    const h = setupDwell({ enabled: false, dwellMs: 200 })
    try {
      expect(h.status).toHaveBeenCalledWith('Ready · Shift+F8')
      await vi.advanceTimersByTimeAsync(3000)
      expect(env.spawn).not.toHaveBeenCalled()
    } finally {
      h.reader.stop()
      vi.useRealTimers()
    }
  })

  it('prefixes browser GeForce NOW commands with stream-browser <hwnd>', async () => {
    const h = setupDwell({ dwellMs: 200, cloud: true, cloudBrowser: true, hwnd: 9001n })
    try {
      await vi.advanceTimersByTimeAsync(260)
      expect(h.readCmd()).toBe('stream-browser 9001 read\n')
    } finally {
      h.reader.stop()
      vi.useRealTimers()
    }
  })

  it('re-triggers after moving > 14px away and returning to the original spot', async () => {
    const h = setupDwell({ dwellMs: 200 })
    try {
      await vi.advanceTimersByTimeAsync(240)
      expect(h.readCmd()).toBe('read\n')
      h.respond([{ text: 'Divine Orb', x: 460, y: 360, width: 120, height: 18 }])
      expect(h.accept).toHaveBeenCalledTimes(1)

      // Move far away briefly (without dwelling) then move back to (500, 400)
      h.state.pointer = { x: 700, y: 400 }
      await vi.advanceTimersByTimeAsync(40)
      h.state.pointer = { x: 500, y: 400 }
      await vi.advanceTimersByTimeAsync(260)
      expect(h.readCmd()).toBe('read\n')
      h.respond([{ text: 'Divine Orb', x: 460, y: 360, width: 120, height: 18 }])
      expect(h.accept).toHaveBeenCalledTimes(2)
    } finally {
      h.reader.stop()
      vi.useRealTimers()
    }
  })

  it('wires hands-free autoHover through Inlays for Uncut Gem, Waystone, and Rare Gear OCR intelligence', async () => {
    vi.useFakeTimers()
    env.spawn.mockReset()
    const input = new PassThrough()
    const output = new PassThrough()
    env.spawn.mockReturnValue(
      Object.assign(new EventEmitter(), {
        stdin: input,
        stdout: output,
        stderr: new PassThrough(),
        kill: vi.fn()
      })
    )
    const show = vi.fn()
    const data = new GameDataStore('unused')
    vi.spyOn(data, 'get').mockReturnValue({
      items: { boots: { name: 'Feathered Sandals', item_class: 'Boots' } }
    })
    const sheet = {
      key: 'guide:arc',
      title: 'Arc Stormweaver',
      className: 'Sorceress',
      ascendancy: 'Stormweaver',
      level: 80,
      variantIndex: 0,
      variantName: 'Endgame',
      variants: [{ index: 0, name: 'Endgame' }],
      lootfilterLinks: [],
      skillSteps: [
        {
          index: 0,
          name: 'Act 3',
          totalSpirit: 0,
          groups: [
            {
              id: '0:0:arc',
              weaponSet: 'both' as const,
              active: { id: 'arc', name: 'Arc', kind: 'active' as const, attribute: 'int' as const },
              supports: [
                { id: 'tempo2', name: 'Arcane Tempo II', kind: 'support' as const, attribute: 'int' as const, tier: 2 as const }
              ]
            }
          ]
        }
      ],
      duplicateSupports: {},
      rotations: [],
      gear: [
        {
          slot: 'Boots' as const,
          slotLabel: 'Boots',
          name: 'Rare Boots',
          baseType: 'Feathered Sandals',
          rarity: 'rare' as const,
          implicits: [],
          explicits: [],
          enchants: [],
          runes: [],
          sockets: 0,
          priority: {
            required: [
              { id: 'movement_velocity', label: '#% increased Movement Speed', required: true, rank: 1 },
              { id: 'maximum_life', label: '+# to Maximum Life', required: true, rank: 2 }
            ],
            optional: []
          }
        }
      ],
      jewels: [],
      spiritBudget: { total: 100, reserved: 0 },
      passivesSummary: {
        totalPoints: 60,
        ascendancyPoints: 4,
        weaponSet1Points: 0,
        weaponSet2Points: 0,
        keystones: ['Mind Over Matter'],
        notables: [],
        attributePicks: { str: 0, dex: 0, int: 10 }
      },
      atlasNodes: [],
      questRewards: [],
      shoppingList: {
        uncutSkillGems: [],
        uncutSpiritGems: [],
        uncutSupportGems: [],
        uniques: [],
        runes: [],
        emotions: [],
        rareBases: []
      },
      notes: {},
      warnings: []
    }
    const runner = new Inlays('fixture', data, {
      game: () => ({ x: 0, y: 0, width: 1600, height: 900 }),
      available: () => true,
      inspectHeld: () => false,
      busy: () => false,
      cloud: () => false,
      hwnd: () => 0n,
      keys: () => ({ skills: false, cancel: false }),
      avoid: () => [],
      current: () => null,
      build: () => ({ state: {} as CompanionState, gear: sheet.gear, sheet }),
      show,
      hide: vi.fn(),
      changed: vi.fn()
    })
    try {
      env.pointer = { x: 500, y: 400 }
      runner.configure(
        normalizeSettings({ inlay: { hover: true, autoHover: true, dwellMs: 200, prices: false } }).inlay,
        'Standard'
      )
      expect(runner.status.reader).toBe('Auto hover · Ready')

      // 1. Uncut Support Gem
      await vi.advanceTimersByTimeAsync(240)
      expect(input.read()?.toString()).toBe('read\n')
      output.write(
        JSON.stringify([
          { x: 430, y: 310, width: 170, height: 20, text: 'Uncut Support Gem' },
          { x: 460, y: 344, width: 100, height: 16, text: 'Tier: 2' }
        ]) + '\n'
      )
      expect(show).toHaveBeenCalledTimes(1)
      expect(show.mock.calls[0][2]).toMatchObject({
        name: 'Uncut Support Gem (Tier 2)',
        caption: 'Cut this next · Act 3',
        tone: 'good'
      })

      // 2. Move > 14px -> Waystone danger
      env.pointer = { x: 600, y: 400 }
      await vi.advanceTimersByTimeAsync(260)
      expect(input.read()?.toString()).toBe('read\n')
      output.write(
        JSON.stringify([
          { x: 520, y: 280, width: 180, height: 20, text: 'Waystone (Tier 15)' },
          { x: 460, y: 320, width: 320, height: 16, text: 'Players cannot Regenerate Life, Mana or Energy Shield' }
        ]) + '\n'
      )
      expect(show).toHaveBeenCalledTimes(2)
      expect(show.mock.calls[1][2]).toMatchObject({
        name: 'Waystone (Tier 15)',
        caption: 'AVOID WAYSTONE · 1 danger mod',
        tone: 'bad'
      })

      // 3. Move > 14px -> Rare Boots with 2 matched priority stats
      env.pointer = { x: 700, y: 400 }
      await vi.advanceTimersByTimeAsync(260)
      expect(input.read()?.toString()).toBe('read\n')
      output.write(
        JSON.stringify([
          { x: 630, y: 290, width: 160, height: 20, text: 'Feathered Sandals' },
          { x: 600, y: 330, width: 220, height: 16, text: '30% increased Movement Speed' },
          { x: 620, y: 356, width: 180, height: 16, text: '+65 to maximum Life' }
        ]) + '\n'
      )
      expect(show).toHaveBeenCalledTimes(3)
      expect(show.mock.calls[2][2]).toMatchObject({
        name: 'Feathered Sandals',
        tone: 'good'
      })
      expect(show.mock.calls[2][2].field.basis).toBe('priority')
      expect(show.mock.calls[2][2].field.guide).toHaveLength(2)
    } finally {
      runner.stop()
      vi.useRealTimers()
    }
  })

  it('latches fatal helper exit/error and timeout so dwell never respawns in a loop or overwrites error status', async () => {
    const h = setupDwell({ dwellMs: 200 })
    try {
      await vi.advanceTimersByTimeAsync(240)
      expect(env.spawn).toHaveBeenCalledTimes(1)
      expect(h.readCmd()).toBe('read\n')

      // Simulate TooltipReader.exe exiting with an error (e.g. missing English OCR)
      h.child.emit('exit', 2)
      expect(h.status).toHaveBeenLastCalledWith('Reader unavailable · check English OCR')

      // Move cursor and dwell repeatedly — must NEVER respawn or overwrite the error status!
      h.state.pointer = { x: 600, y: 400 }
      await vi.advanceTimersByTimeAsync(2000)
      h.state.pointer = { x: 750, y: 420 }
      await vi.advanceTimersByTimeAsync(2000)
      expect(env.spawn).toHaveBeenCalledTimes(1)
      expect(h.status).toHaveBeenLastCalledWith('Reader unavailable · check English OCR')

      // Even clear() must not overwrite the latched failure status back to Auto hover · Ready
      h.reader.clear()
      expect(h.status).toHaveBeenLastCalledWith('Reader unavailable · check English OCR')
    } finally {
      h.reader.stop()
      vi.useRealTimers()
    }
  })

  it('latches timeout so dwell stops auto-respawning until an explicit manual retry', async () => {
    const h = setupDwell({ dwellMs: 200 })
    try {
      await vi.advanceTimersByTimeAsync(240)
      expect(env.spawn).toHaveBeenCalledTimes(1)
      expect(h.readCmd()).toBe('read\n')

      // Helper hangs > 6000ms -> timeout kills helper and latches failure
      await vi.advanceTimersByTimeAsync(6200)
      expect(h.child.kill).toHaveBeenCalledTimes(1)
      expect(h.status).toHaveBeenLastCalledWith('Reader timed out')

      // Moving & dwelling must NOT respawn
      h.state.pointer = { x: 640, y: 420 }
      await vi.advanceTimersByTimeAsync(2000)
      expect(env.spawn).toHaveBeenCalledTimes(1)
      expect(h.status).toHaveBeenLastCalledWith('Reader timed out')
    } finally {
      h.reader.stop()
      vi.useRealTimers()
    }
  })

  it('cancels in-flight non-viewport dwell reads logically on click without killing helper, and drops busy responses', async () => {
    const h = setupDwell({ dwellMs: 200 })
    try {
      await vi.advanceTimersByTimeAsync(240)
      expect(env.spawn).toHaveBeenCalledTimes(1)
      expect(h.readCmd()).toBe('read\n')

      // User clicks while dwell OCR is in flight -> keys.cancel = true
      h.state.keys.cancel = true
      await vi.advanceTimersByTimeAsync(40)
      expect(h.child.kill).not.toHaveBeenCalled()
      h.state.keys.cancel = false

      // Stale stdout arrives -> ignored cleanly; warm process stays alive and lastDwellAnchor preserved
      h.respond([{ text: 'Divine Orb', x: 460, y: 360, width: 120, height: 18 }])
      expect(h.accept).not.toHaveBeenCalled()

      // Staying at same spot after click does NOT loop-rescan
      await vi.advanceTimersByTimeAsync(600)
      expect(h.readCmd()).toBeUndefined()

      // Moving > 14px away triggers next read on the SAME warm child (no respawn!)
      h.state.pointer = { x: 580, y: 400 }
      await vi.advanceTimersByTimeAsync(260)
      expect(env.spawn).toHaveBeenCalledTimes(1)
      expect(h.readCmd()).toBe('read\n')

      // If user becomes busy (modifier/click held) before OCR returns, drop the stale dwell result
      h.state.busy = true
      h.respond([{ text: 'Chaos Orb', x: 540, y: 360, width: 120, height: 18 }])
      expect(h.accept).not.toHaveBeenCalled()
    } finally {
      h.reader.stop()
      vi.useRealTimers()
    }
  })

  it('never kills TooltipReader.exe on LMB, Esc, or Ctrl during an in-flight dwell read', async () => {
    const h = setupDwell({ dwellMs: 200 })
    try {
      // 1. In-flight dwell read + Ctrl held (busy = true) -> logically discarded, no kill
      await vi.advanceTimersByTimeAsync(240)
      expect(env.spawn).toHaveBeenCalledTimes(1)
      expect(h.readCmd()).toBe('read\n')
      h.state.busy = true
      await vi.advanceTimersByTimeAsync(40)
      expect(h.child.kill).not.toHaveBeenCalled()
      h.state.busy = false
      h.respond([{ text: 'Divine Orb', x: 460, y: 360, width: 120, height: 18 }])
      expect(h.accept).not.toHaveBeenCalled()

      // 2. Move > 14px -> dwell read -> Esc/LMB (keys.cancel = true) right as stdout arrives -> no kill, lastDwellAnchor preserved
      h.state.pointer = { x: 600, y: 400 }
      await vi.advanceTimersByTimeAsync(260)
      expect(h.readCmd()).toBe('read\n')
      h.state.keys.cancel = true
      h.respond([{ text: 'Divine Orb', x: 560, y: 360, width: 120, height: 18 }])
      expect(h.accept).not.toHaveBeenCalled()
      expect(h.child.kill).not.toHaveBeenCalled()
      h.state.keys.cancel = false
      await vi.advanceTimersByTimeAsync(600)
      expect(h.readCmd()).toBeUndefined()
      expect(env.spawn).toHaveBeenCalledTimes(1)
    } finally {
      h.reader.stop()
      vi.useRealTimers()
    }
  })

  it('blocks unguarded buildHints passive fallback on full-frame OCR when matchOcrPassiveNode rejects', async () => {
    vi.useFakeTimers()
    env.spawn.mockReset()
    const input = new PassThrough()
    const output = new PassThrough()
    env.spawn.mockReturnValue(
      Object.assign(new EventEmitter(), {
        stdin: input,
        stdout: output,
        stderr: new PassThrough(),
        kill: vi.fn()
      })
    )
    const show = vi.fn()
    const hide = vi.fn()
    const data = new GameDataStore('unused')
    const state = {
      passiveNextSteps: [
        {
          id: 2,
          name: 'Pure Power',
          kind: 'notable' as const,
          stats: ['2% increased Lightning Damage per 10 Intelligence'],
          order: 4
        }
      ]
    } as unknown as CompanionState
    const tree = {
      nodes: [
        {
          id: 2,
          name: 'Pure Power',
          kind: 'notable' as const,
          x: 0,
          y: 0,
          stats: ['2% increased Lightning Damage per 10 Intelligence'],
          taken: true,
          order: 4
        }
      ],
      edges: [],
      bounds: { minX: 0, maxX: 0, minY: 0, maxY: 0 },
      steps: [],
      activeStepIndex: 0,
      allocatedIds: [2],
      allocationOrder: [2],
      weaponSet1Ids: [],
      weaponSet2Ids: [],
      totalPoints: 1,
      ascendancyPoints: 0,
      attributeTotals: { str: 0, dex: 0, int: 0 }
    }
    const runner = new Inlays('fixture', data, {
      game: () => ({ x: 0, y: 0, width: 1600, height: 900 }),
      available: () => true,
      inspectHeld: () => false,
      busy: () => false,
      cloud: () => false,
      hwnd: () => 0n,
      keys: () => ({ skills: false, cancel: false }),
      avoid: () => [],
      current: () => null,
      build: () => ({ state, gear: [], tree, markerOrder: 0 }),
      show,
      hide,
      changed: vi.fn()
    })
    try {
      env.pointer = { x: 500, y: 400 }
      runner.configure(
        normalizeSettings({ inlay: { hover: true, autoHover: true, dwellMs: 200, prices: false } }).inlay,
        'Standard'
      )
      await vi.advanceTimersByTimeAsync(240)
      expect(input.read()?.toString()).toBe('read\n')
      // Bare UI text "Pure Power" without passive stat lines — must NOT fall back to "Passive tree · Step 4"!
      output.write(JSON.stringify([{ x: 450, y: 390, width: 130, height: 20, text: 'Pure Power' }]) + '\n')
      expect(show).not.toHaveBeenCalled()
      expect(hide).toHaveBeenCalled()

      // Gem tooltip titled "Pure Power" with Cost/Cast Time — must also NOT fall back!
      env.pointer = { x: 600, y: 400 }
      await vi.advanceTimersByTimeAsync(260)
      expect(input.read()?.toString()).toBe('read\n')
      output.write(
        JSON.stringify([
          { x: 550, y: 340, width: 130, height: 20, text: 'Pure Power' },
          { x: 550, y: 368, width: 120, height: 16, text: 'Cost: 24 Mana' },
          { x: 520, y: 392, width: 260, height: 16, text: '2% increased Lightning Damage per 10 Intelligence' }
        ]) + '\n'
      )
      expect(show).not.toHaveBeenCalled()
    } finally {
      runner.stop()
      vi.useRealTimers()
    }
  })

  it('does not let a distant Uncut Gem or Waystone hijack a closer hovered item under cursor', async () => {
    vi.useFakeTimers()
    env.spawn.mockReset()
    const input = new PassThrough()
    const output = new PassThrough()
    env.spawn.mockReturnValue(
      Object.assign(new EventEmitter(), {
        stdin: input,
        stdout: output,
        stderr: new PassThrough(),
        kill: vi.fn()
      })
    )
    const show = vi.fn()
    const data = new GameDataStore('unused')
    const sheet = {
      key: 'guide:arc',
      title: 'Arc',
      className: 'Sorceress',
      level: 80,
      variantIndex: 0,
      variantName: 'Endgame',
      variants: [{ index: 0, name: 'Endgame' }],
      lootfilterLinks: [],
      skillSteps: [
        {
          index: 0,
          name: 'Act 3',
          totalSpirit: 0,
          groups: [
            {
              id: '0:0:arc',
              weaponSet: 'both' as const,
              active: { id: 'arc', name: 'Arc', kind: 'active' as const, attribute: 'int' as const },
              supports: []
            }
          ]
        }
      ],
      duplicateSupports: {},
      rotations: [],
      gear: [],
      jewels: [],
      spiritBudget: { total: 100, reserved: 0 },
      passivesSummary: {
        totalPoints: 10,
        ascendancyPoints: 0,
        weaponSet1Points: 0,
        weaponSet2Points: 0,
        keystones: [],
        notables: [],
        attributePicks: { str: 0, dex: 0, int: 0 }
      },
      atlasNodes: [],
      questRewards: [],
      shoppingList: {
        uncutSkillGems: [],
        uncutSpiritGems: [],
        uncutSupportGems: [],
        uniques: [],
        runes: [],
        emotions: [],
        rareBases: []
      },
      notes: {},
      warnings: []
    }
    const runner = new Inlays('fixture', data, {
      game: () => ({ x: 0, y: 0, width: 1600, height: 900 }),
      available: () => true,
      inspectHeld: () => false,
      busy: () => false,
      cloud: () => false,
      hwnd: () => 0n,
      keys: () => ({ skills: false, cancel: false }),
      avoid: () => [],
      current: () => null,
      build: () => ({ state: {} as CompanionState, gear: [], sheet }),
      show,
      hide: vi.fn(),
      changed: vi.fn()
    })
    vi.spyOn(runner.market, 'leagues').mockResolvedValue(['Standard'])
    vi.spyOn(runner.market, 'load').mockImplementation(async (_, category) => {
      if (category === 'Currency') {
        return new Map([['divineorb', { name: 'Divine Orb', unit: 'exalted', low: 80, high: 80 }]])
      }
      return new Map()
    })
    try {
      env.pointer = { x: 500, y: 400 }
      runner.configure(
        normalizeSettings({ inlay: { hover: true, autoHover: true, dwellMs: 200, prices: true } }).inlay,
        'Standard'
      )
      await vi.advanceTimersByTimeAsync(900)
      expect(input.read()?.toString()).toBe('read\n')
      // Divine Orb is right under cursor (500, 400); Uncut Support Gem is 320px away at (120, 120)
      output.write(
        JSON.stringify([
          { x: 100, y: 120, width: 170, height: 20, text: 'Uncut Support Gem' },
          { x: 120, y: 146, width: 80, height: 16, text: 'Tier: 2' },
          { x: 450, y: 390, width: 120, height: 20, text: 'Divine Orb' }
        ]) + '\n'
      )
      expect(show).toHaveBeenCalledTimes(1)
      expect(show.mock.calls[0][2].name).toBe('Divine Orb')
    } finally {
      runner.stop()
      vi.useRealTimers()
    }
  })
})
