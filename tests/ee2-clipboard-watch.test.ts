import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ClipboardWatcher,
  hotkeyToVks,
  type ClipboardEntryEvent,
  type ClipboardPort
} from '../src/main/ee2/clipboard-watch'

const VK_SHIFT = 0x10
const VK_CONTROL = 0x11
const VK_MENU = 0x12
const VK_C = 0x43
const VK_D = 0x44
const VK_F4 = 0x73

const RARE_STAFF_TEXT = [
  'Item Class: Staves',
  'Rarity: Rare',
  'Blight Song',
  'Chiming Staff',
  '--------',
  'Quality: +20% (augmented)',
  'Sockets: S S',
  '--------',
  'Requirements:',
  'Level: 65',
  'Int: 151',
  '--------',
  'Item Level: 78',
  '--------',
  '+5 to Level of all Lightning Spell Skills',
  '118% increased Spell Damage'
].join('\n')

const UNCUT_GEM_TEXT = [
  'Item Class: Uncut Skill Gems',
  'Rarity: Currency',
  'Uncut Skill Gem',
  '--------',
  'Level: 7',
  '--------',
  'Right click to engrave a Skill Gem.'
].join('\n')

const WAYSTONE_TEXT = [
  'Item Class: Waystones',
  'Rarity: Rare',
  'Dread Path',
  'Waystone (Tier 15)',
  '--------',
  'Waystone Tier: 15',
  'Waystone Drop Chance: +180% (augmented)',
  '--------',
  'Item Level: 81',
  '--------',
  'Monsters reflect 18% of Physical Damage'
].join('\n')

interface FakeClipboardRig {
  port: ClipboardPort
  seq: number
  text: string
  active: boolean
  cursor: { x: number; y: number }
  downKeys: Set<number>
  readTextError: Error | null
  sequenceCalls: number
  readTextCalls: number
  keyDownCalls: number
  cursorCalls: number
}

function createRig(initial?: Partial<Pick<FakeClipboardRig, 'seq' | 'text' | 'active'>>): FakeClipboardRig {
  const rig: FakeClipboardRig = {
    seq: initial?.seq ?? 1,
    text: initial?.text ?? '',
    active: initial?.active ?? true,
    cursor: { x: 640, y: 420 },
    downKeys: new Set<number>(),
    readTextError: null,
    sequenceCalls: 0,
    readTextCalls: 0,
    keyDownCalls: 0,
    cursorCalls: 0,
    port: null as unknown as ClipboardPort
  }

  rig.port = {
    sequenceNumber: () => {
      rig.sequenceCalls += 1
      return rig.seq
    },
    readText: () => {
      rig.readTextCalls += 1
      if (rig.readTextError) throw rig.readTextError
      return rig.text
    },
    keyDown: (vk: number) => {
      rig.keyDownCalls += 1
      return rig.downKeys.has(vk)
    },
    cursorPos: () => {
      rig.cursorCalls += 1
      return { ...rig.cursor }
    },
    isTargetActive: () => rig.active
  }

  return rig
}

afterEach(() => {
  vi.useRealTimers()
})

describe('hotkeyToVks', () => {
  it('converts standard hotkeys and chords to Windows virtual key codes', () => {
    expect(hotkeyToVks('Ctrl+D')).toEqual([0x11, 0x44])
    expect(hotkeyToVks('Alt+D')).toEqual([0x12, 0x44])
    expect(hotkeyToVks('F6')).toEqual([0x75])
    expect(hotkeyToVks('G')).toEqual([0x47])
    expect(hotkeyToVks('Shift + Space')).toEqual([0x10, 0x20])
    expect(hotkeyToVks('alt + ctrl + f12')).toEqual([0x11, 0x12, 0x7b])
    expect(hotkeyToVks('Ctrl + `')).toEqual([0x11, 0xc0])
  })

  it('returns empty array for empty or unrecognized keys to prevent false matches', () => {
    expect(hotkeyToVks('')).toEqual([])
    expect(hotkeyToVks('   ')).toEqual([])
    expect(hotkeyToVks('Ctrl+UnknownKeyName')).toEqual([])
  })
})

describe('ClipboardWatcher', () => {
  it('polls getClipboardSequenceNumber ONLY when PoE 2 or EE2 is active', () => {
    const rig = createRig({ active: false, seq: 5, text: RARE_STAFF_TEXT })
    const watcher = new ClipboardWatcher(rig.port, { now: () => 1000 })
    const events: ClipboardEntryEvent[] = []
    watcher.on('entry', (e) => events.push(e))

    watcher.tick()
    rig.seq = 6
    watcher.tick()

    expect(rig.sequenceCalls).toBe(0)
    expect(rig.readTextCalls).toBe(0)
    expect(rig.keyDownCalls).toBe(0)
    expect(rig.cursorCalls).toBe(0)
    expect(events).toHaveLength(0)
  })

  it('baselines on first active tick without emitting stale pre-existing clipboard text', () => {
    const rig = createRig({ active: true, seq: 10, text: RARE_STAFF_TEXT })
    let now = 1000
    const watcher = new ClipboardWatcher(rig.port, { now: () => now })
    const events: ClipboardEntryEvent[] = []
    watcher.on('entry', (e) => events.push(e))

    watcher.tick()
    expect(events).toHaveLength(0)
    expect(rig.readTextCalls).toBe(1)

    // Unchanged sequence number must stay silent and not read clipboard again
    now = 1060
    watcher.tick()
    expect(events).toHaveLength(0)
    expect(rig.readTextCalls).toBe(1)
  })

  it('emits parsed PoE 2 entries tagged as ctrl-c on sequence change without EE2 chord', () => {
    const rig = createRig({ active: true, seq: 1, text: '' })
    let now = 1000
    const watcher = new ClipboardWatcher(rig.port, { now: () => now })
    const events: ClipboardEntryEvent[] = []
    watcher.on('entry', (e) => events.push(e))

    watcher.tick() // baseline

    now = 1060
    rig.downKeys.add(VK_CONTROL)
    rig.downKeys.add(VK_C)
    rig.seq = 2
    rig.text = RARE_STAFF_TEXT
    rig.cursor = { x: 812, y: 390 }
    watcher.tick()

    expect(events).toHaveLength(1)
    expect(events[0].source).toBe('ctrl-c')
    expect(events[0].entry.kind).toBe('equipment')
    expect(events[0].cursor).toEqual({ x: 812, y: 390 })
    expect(events[0].at).toBe(1060)
    expect(events[0].sequenceNumber).toBe(2)
  })

  it('tags source as ee2-ctrl-d when Ctrl+D or Alt+D was pressed within the recent window', () => {
    const rig = createRig({ active: true, seq: 1, text: '' })
    let now = 2000
    const watcher = new ClipboardWatcher(rig.port, {
      priceCheckHotkeys: ['Alt+D', 'Ctrl+D'],
      now: () => now
    })
    const events: ClipboardEntryEvent[] = []
    watcher.on('entry', (e) => events.push(e))

    watcher.tick() // baseline

    // User presses Ctrl+D at t=2060
    now = 2060
    rig.downKeys.add(VK_CONTROL)
    rig.downKeys.add(VK_D)
    watcher.tick()

    // User releases Ctrl+D; EE2 copies item 120ms later at t=2180
    now = 2180
    rig.downKeys.clear()
    rig.seq = 2
    rig.text = RARE_STAFF_TEXT
    watcher.tick()

    expect(events).toHaveLength(1)
    expect(events[0].source).toBe('ee2-ctrl-d')

    // User presses Alt+D at t=3000 and item copies on the same tick
    now = 3000
    rig.downKeys.add(VK_MENU)
    rig.downKeys.add(VK_D)
    rig.seq = 3
    rig.text = UNCUT_GEM_TEXT
    watcher.tick()

    expect(events).toHaveLength(2)
    expect(events[1].source).toBe('ee2-ctrl-d')
    expect(events[1].entry.kind).toBe('uncut_gem')
  })

  it('does not tag ctrl-c as ee2-ctrl-d after the price-check window expires or after prior EE2 event was consumed', () => {
    const rig = createRig({ active: true, seq: 1, text: '' })
    let now = 1000
    const watcher = new ClipboardWatcher(rig.port, {
      priceCheckHotkeys: ['Ctrl+D'],
      now: () => now
    })
    const events: ClipboardEntryEvent[] = []
    watcher.on('entry', (e) => events.push(e))

    watcher.tick()

    // Case 1: Ctrl+D pressed, released, then clipboard changes 700ms later (> 600ms window)
    now = 1060
    rig.downKeys.add(VK_CONTROL)
    rig.downKeys.add(VK_D)
    watcher.tick()

    now = 1761
    rig.downKeys.clear()
    rig.seq = 2
    rig.text = RARE_STAFF_TEXT
    watcher.tick()

    expect(events).toHaveLength(1)
    expect(events[0].source).toBe('ctrl-c')

    // Case 2: Ctrl+D emits item 1, then quick Ctrl+C on item 2 180ms later must be ctrl-c
    now = 3000
    rig.downKeys.add(VK_CONTROL)
    rig.downKeys.add(VK_D)
    watcher.tick()

    now = 3060
    rig.downKeys.clear()
    rig.seq = 3
    rig.text = UNCUT_GEM_TEXT
    watcher.tick()

    now = 3240
    rig.seq = 4
    rig.text = WAYSTONE_TEXT
    watcher.tick()

    expect(events).toHaveLength(3)
    expect(events[1].source).toBe('ee2-ctrl-d')
    expect(events[2].source).toBe('ctrl-c')
    expect(events[2].entry.kind).toBe('waystone')
  })

  it('does not re-arm ee2-ctrl-d while the same Ctrl+D keypress remains held after emission', () => {
    const rig = createRig({ active: true, seq: 1, text: '' })
    let now = 1000
    const watcher = new ClipboardWatcher(rig.port, {
      priceCheckHotkeys: ['Ctrl+D'],
      now: () => now
    })
    const events: ClipboardEntryEvent[] = []
    watcher.on('entry', (e) => events.push(e))

    watcher.tick()

    // User presses Ctrl+D and holds it across 3 ticks (~180ms human keypress)
    now = 1060
    rig.downKeys.add(VK_CONTROL)
    rig.downKeys.add(VK_D)
    watcher.tick()

    // Tick 2: Item 1 copies while Ctrl+D is still held -> emits ee2-ctrl-d
    now = 1120
    rig.seq = 2
    rig.text = RARE_STAFF_TEXT
    watcher.tick()

    // Tick 3: Ctrl+D is STILL held (user lifting finger) -> must NOT re-arm
    now = 1180
    watcher.tick()

    // Tick 4: Ctrl+D released
    now = 1240
    rig.downKeys.clear()
    watcher.tick()

    // Tick 5: User presses Ctrl+C on Item 2 200ms later -> must be ctrl-c
    now = 1440
    rig.seq = 3
    rig.text = WAYSTONE_TEXT
    watcher.tick()

    expect(events).toHaveLength(2)
    expect(events[0].source).toBe('ee2-ctrl-d')
    expect(events[1].source).toBe('ctrl-c')
  })

  it('captures PoE 2 item immediately before EE2 restoreClipboard restores previous non-PoE2 clipboard', () => {
    const rig = createRig({ active: true, seq: 10, text: 'https://maxroll.gg/poe2' })
    let now = 5000
    const watcher = new ClipboardWatcher(rig.port, { now: () => now })
    const events: ClipboardEntryEvent[] = []
    watcher.on('entry', (e) => events.push(e))

    watcher.tick() // baseline seq=10

    // Tick 1: User presses Ctrl+D, PoE 2 puts item onto clipboard (seq=11)
    now = 5060
    rig.downKeys.add(VK_CONTROL)
    rig.downKeys.add(VK_D)
    rig.seq = 11
    rig.text = RARE_STAFF_TEXT
    watcher.tick()

    // Tick 2: EE2 restoreClipboard=true immediately restores old URL (seq=12)
    now = 5120
    rig.downKeys.clear()
    rig.seq = 12
    rig.text = 'https://maxroll.gg/poe2'
    watcher.tick()

    expect(events).toHaveLength(1)
    expect(events[0].entry.kind).toBe('equipment')
    expect(events[0].source).toBe('ee2-ctrl-d')
  })

  it('suppresses EE2 restoreClipboard restoring a different prior PoE 2 item across repeated Ctrl+D checks, while allowing manual Ctrl+C after window', () => {
    const rig = createRig({ active: true, seq: 1, text: '' })
    let now = 10_000
    const watcher = new ClipboardWatcher(rig.port, {
      priceCheckHotkeys: ['Ctrl+D'],
      now: () => now
    })
    const events: ClipboardEntryEvent[] = []
    watcher.on('entry', (e) => events.push(e))

    watcher.tick() // baseline seq=1

    // 1. Manual Ctrl+C Item A (RARE_STAFF_TEXT)
    now = 10_100
    rig.seq = 2
    rig.text = RARE_STAFF_TEXT
    watcher.tick()
    expect(events).toHaveLength(1)
    expect(events[0].source).toBe('ctrl-c')
    expect(events[0].entry.kind).toBe('equipment')

    // 2. Ctrl+D Item B (UNCUT_GEM_TEXT)
    now = 11_000
    rig.downKeys.add(VK_CONTROL)
    rig.downKeys.add(VK_D)
    rig.seq = 3
    rig.text = UNCUT_GEM_TEXT
    watcher.tick()
    expect(events).toHaveLength(2)
    expect(events[1].source).toBe('ee2-ctrl-d')
    expect(events[1].entry.kind).toBe('uncut_gem')

    // 3. EE2 restoreClipboard=true restores Item A ~80ms later -> must NOT emit!
    now = 11_080
    rig.downKeys.clear()
    rig.seq = 4
    rig.text = RARE_STAFF_TEXT
    watcher.tick()
    expect(events).toHaveLength(2)

    // 4. Ctrl+D Item C (WAYSTONE_TEXT) -> prior clipboard is still Item A!
    now = 12_000
    rig.downKeys.add(VK_CONTROL)
    rig.downKeys.add(VK_D)
    rig.seq = 5
    rig.text = WAYSTONE_TEXT
    watcher.tick()
    expect(events).toHaveLength(3)
    expect(events[2].source).toBe('ee2-ctrl-d')
    expect(events[2].entry.kind).toBe('waystone')

    // 5. EE2 restores Item A ~80ms later -> must NOT emit!
    now = 12_080
    rig.downKeys.clear()
    rig.seq = 6
    rig.text = RARE_STAFF_TEXT
    watcher.tick()
    expect(events).toHaveLength(3)

    // 6. Manual Ctrl+C Item A after restore window expires -> DOES emit!
    now = 13_500
    rig.seq = 7
    rig.text = RARE_STAFF_TEXT
    watcher.tick()
    expect(events).toHaveLength(4)
    expect(events[3].source).toBe('ctrl-c')
    expect(events[3].entry.kind).toBe('equipment')
  })

  it('suppresses EE2 restoreClipboard when prior PoE 2 Item A was already on the clipboard before watcher became active', () => {
    const rig = createRig({ active: true, seq: 10, text: RARE_STAFF_TEXT })
    let now = 20_000
    const watcher = new ClipboardWatcher(rig.port, {
      priceCheckHotkeys: ['Ctrl+D'],
      now: () => now
    })
    const events: ClipboardEntryEvent[] = []
    watcher.on('entry', (e) => events.push(e))

    // Initial baseline snapshot captures pre-existing Item A without emitting
    watcher.tick()
    expect(events).toHaveLength(0)

    // Ctrl+D on Item B (WAYSTONE_TEXT)
    now = 20_100
    rig.downKeys.add(VK_CONTROL)
    rig.downKeys.add(VK_D)
    rig.seq = 11
    rig.text = WAYSTONE_TEXT
    watcher.tick()
    expect(events).toHaveLength(1)
    expect(events[0].source).toBe('ee2-ctrl-d')
    expect(events[0].entry.kind).toBe('waystone')

    // EE2 restores pre-existing Item A ~80ms later -> must NOT emit!
    now = 20_180
    rig.downKeys.clear()
    rig.seq = 12
    rig.text = RARE_STAFF_TEXT
    watcher.tick()
    expect(events).toHaveLength(1)

    // Also verify baseline snapshot does not throw when readText is transiently locked
    const lockedRig = createRig({ active: true, seq: 1, text: RARE_STAFF_TEXT })
    lockedRig.readTextError = new Error('OpenClipboard busy')
    const safeWatcher = new ClipboardWatcher(lockedRig.port, { now: () => 1000 })
    expect(() => safeWatcher.tick()).not.toThrow()
  })

  it('consumes price-check chord and re-arms EE2 restore guard when Alt+D then Ctrl+D hits the same item within dedupWindowMs', () => {
    const rig = createRig({ active: true, seq: 1, text: RARE_STAFF_TEXT })
    let now = 11_000
    const watcher = new ClipboardWatcher(rig.port, {
      priceCheckHotkeys: ['Alt+D', 'Ctrl+D'],
      now: () => now
    })
    const events: ClipboardEntryEvent[] = []
    watcher.on('entry', (e) => events.push(e))

    // Baseline captures prior clipboard Item A (RARE_STAFF_TEXT)
    watcher.tick()
    expect(events).toHaveLength(0)

    // 1. Alt+D (peek) on Item B (UNCUT_GEM_TEXT)
    now = 11_060
    rig.downKeys.add(VK_MENU)
    rig.downKeys.add(VK_D)
    rig.seq = 2
    rig.text = UNCUT_GEM_TEXT
    watcher.tick()
    expect(events).toHaveLength(1)
    expect(events[0].source).toBe('ee2-ctrl-d')
    expect(events[0].entry.kind).toBe('uncut_gem')

    // 2. EE2 restores Item A ~80ms later -> suppressed
    now = 11_140
    rig.downKeys.clear()
    rig.seq = 3
    rig.text = RARE_STAFF_TEXT
    watcher.tick()
    expect(events).toHaveLength(1)

    // 3. Ctrl+D (lock) on same Item B within dedupWindowMs (500ms) -> deduped, must consume chord & re-arm restore guard
    now = 11_300
    rig.downKeys.add(VK_CONTROL)
    rig.downKeys.add(VK_D)
    rig.seq = 4
    rig.text = UNCUT_GEM_TEXT
    watcher.tick()
    expect(events).toHaveLength(1)

    // 4. EE2 restores Item A ~80ms later -> MUST be suppressed (not emitted as ee2-ctrl-d or ctrl-c)
    now = 11_380
    rig.downKeys.clear()
    rig.seq = 5
    rig.text = RARE_STAFF_TEXT
    watcher.tick()
    expect(events).toHaveLength(1)

    // 5. Next Ctrl+C on Item C (WAYSTONE_TEXT) 150ms later must be tagged ctrl-c (prior Ctrl+D was consumed)
    now = 11_530
    rig.seq = 6
    rig.text = WAYSTONE_TEXT
    watcher.tick()
    expect(events).toHaveLength(2)
    expect(events[1].source).toBe('ctrl-c')
    expect(events[1].entry.kind).toBe('waystone')
  })

  it('deduplicates identical raw PoE 2 text within the short window (e.g. EE2 restoring identical item) but allows re-copy after window', () => {
    const rig = createRig({ active: true, seq: 1, text: '' })
    let now = 10_000
    const watcher = new ClipboardWatcher(rig.port, { now: () => now })
    const events: ClipboardEntryEvent[] = []
    watcher.on('entry', (e) => events.push(e))

    watcher.tick()

    // First copy
    now = 10_060
    rig.seq = 2
    rig.text = RARE_STAFF_TEXT
    watcher.tick()
    expect(events).toHaveLength(1)

    // Duplicate raw text 120ms later with bumped sequence number (e.g. restoreClipboard)
    now = 10_180
    rig.seq = 3
    rig.text = RARE_STAFF_TEXT
    watcher.tick()
    expect(events).toHaveLength(1)

    // Same item intentionally re-copied 1500ms later
    now = 11_600
    rig.seq = 4
    rig.text = RARE_STAFF_TEXT
    watcher.tick()
    expect(events).toHaveLength(2)
  })

  it('silently ignores non-PoE2 clipboard text without emitting', () => {
    const rig = createRig({ active: true, seq: 1, text: '' })
    let now = 1000
    const watcher = new ClipboardWatcher(rig.port, { now: () => now })
    const events: ClipboardEntryEvent[] = []
    watcher.on('entry', (e) => events.push(e))

    watcher.tick()

    for (const noise of [
      'hello world',
      'https://www.pathofexile.com/trade2',
      '{"json": true}',
      '   \n  ',
      'Rarity: Rare\nNot actually a PoE item'
    ]) {
      now += 100
      rig.seq += 1
      rig.text = noise
      watcher.tick()
    }

    expect(events).toHaveLength(0)
  })

  it('re-baselines when PoE 2 regains focus so clipboard copies outside the game do not emit', () => {
    const rig = createRig({ active: true, seq: 1, text: '' })
    let now = 1000
    const watcher = new ClipboardWatcher(rig.port, { now: () => now })
    const events: ClipboardEntryEvent[] = []
    watcher.on('entry', (e) => events.push(e))

    watcher.tick() // active baseline seq=1

    // User alt-tabs away and copies a PoE 2 item snippet from Discord
    now = 1100
    rig.active = false
    rig.seq = 2
    rig.text = RARE_STAFF_TEXT
    watcher.tick()
    expect(events).toHaveLength(0)

    // User alt-tabs back to PoE 2 -> must re-baseline without emitting the Discord copy
    now = 1200
    rig.active = true
    watcher.tick()
    expect(events).toHaveLength(0)

    // Copying a new item in PoE 2 now emits normally
    now = 1300
    rig.seq = 3
    rig.text = WAYSTONE_TEXT
    watcher.tick()
    expect(events).toHaveLength(1)
    expect(events[0].entry.kind).toBe('waystone')
  })

  it('clears stale price-check chord timestamp when target loses focus so later Ctrl+C is not mis-tagged', () => {
    const rig = createRig({ active: true, seq: 1, text: '' })
    let now = 1000
    const watcher = new ClipboardWatcher(rig.port, {
      priceCheckHotkeys: ['Ctrl+D'],
      now: () => now
    })
    const events: ClipboardEntryEvent[] = []
    watcher.on('entry', (e) => events.push(e))

    watcher.tick()

    // User presses Ctrl+D before alt-tabbing out (nothing copied)
    now = 1060
    rig.downKeys.add(VK_CONTROL)
    rig.downKeys.add(VK_D)
    watcher.tick()

    // Target loses focus, then regains focus within 600ms
    now = 1120
    rig.downKeys.clear()
    rig.active = false
    watcher.tick()

    now = 1180
    rig.active = true
    watcher.tick()

    // User presses Ctrl+C at t=1240 (< 600ms since old Ctrl+D) -> must be ctrl-c!
    now = 1240
    rig.seq = 2
    rig.text = RARE_STAFF_TEXT
    watcher.tick()

    expect(events).toHaveLength(1)
    expect(events[0].source).toBe('ctrl-c')
  })

  it('supports updating priceCheckHotkeys dynamically via setPriceCheckHotkeys', () => {
    const rig = createRig({ active: true, seq: 1, text: '' })
    let now = 1000
    const watcher = new ClipboardWatcher(rig.port, {
      priceCheckHotkeys: ['Ctrl+D'],
      now: () => now
    })
    const events: ClipboardEntryEvent[] = []
    watcher.on('entry', (e) => events.push(e))

    watcher.tick()

    watcher.setPriceCheckHotkeys(['Shift+F4'])

    // Old Ctrl+D should no longer tag ee2-ctrl-d
    now = 1060
    rig.downKeys.add(VK_CONTROL)
    rig.downKeys.add(VK_D)
    rig.seq = 2
    rig.text = RARE_STAFF_TEXT
    watcher.tick()
    expect(events[0].source).toBe('ctrl-c')

    // New Shift+F4 tags ee2-ctrl-d
    now = 2000
    rig.downKeys.clear()
    rig.downKeys.add(VK_SHIFT)
    rig.downKeys.add(VK_F4)
    rig.seq = 3
    rig.text = UNCUT_GEM_TEXT
    watcher.tick()
    expect(events[1].source).toBe('ee2-ctrl-d')
  })

  it('retries cleanly on next tick if readText transiently throws (Windows clipboard lock contention)', () => {
    const rig = createRig({ active: true, seq: 1, text: '' })
    let now = 1000
    const watcher = new ClipboardWatcher(rig.port, { now: () => now })
    const events: ClipboardEntryEvent[] = []
    watcher.on('entry', (e) => events.push(e))

    watcher.tick()

    now = 1060
    rig.seq = 2
    rig.text = RARE_STAFF_TEXT
    rig.readTextError = new Error('OpenClipboard busy')
    expect(() => watcher.tick()).not.toThrow()
    expect(events).toHaveLength(0)

    // Lock clears on next tick with same seq=2 -> retried and emitted!
    now = 1120
    rig.readTextError = null
    watcher.tick()
    expect(events).toHaveLength(1)
    expect(events[0].sequenceNumber).toBe(2)
  })

  it('polls automatically between start() and stop() using pollMs', () => {
    vi.useFakeTimers()
    const rig = createRig({ active: true, seq: 1, text: '' })
    const watcher = new ClipboardWatcher(rig.port, { pollMs: 60 })
    const events: ClipboardEntryEvent[] = []
    watcher.on('entry', (e) => events.push(e))

    watcher.start()
    watcher.start() // idempotent

    rig.seq = 2
    rig.text = RARE_STAFF_TEXT
    vi.advanceTimersByTime(60)
    expect(events).toHaveLength(1)

    watcher.stop()
    rig.seq = 3
    rig.text = WAYSTONE_TEXT
    vi.advanceTimersByTime(180)
    expect(events).toHaveLength(1)
  })
})
