import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CompanionMode } from '@shared/poe2-types'
import { PanelCompanionWatcher, type PanelKeyPort } from '../src/main/live/panel-companion'

const VK_RETURN = 0x0d
const VK_SHIFT = 0x10
const VK_CONTROL = 0x11
const VK_MENU = 0x12
const VK_ESCAPE = 0x1b
const VK_G = 0x47
const VK_P = 0x50
const VK_S = 0x53
const VK_F4 = 0x73

interface FakeKeyRig {
  port: PanelKeyPort
  foreground: boolean
  down: Set<number>
}

function createRig(foreground = true): FakeKeyRig {
  const rig: FakeKeyRig = {
    foreground,
    down: new Set<number>(),
    port: null as unknown as PanelKeyPort
  }
  rig.port = {
    keyDown: (vk: number) => rig.down.has(vk),
    isGameForeground: () => rig.foreground
  }
  return rig
}

afterEach(() => {
  vi.useRealTimers()
})

describe('PanelCompanionWatcher', () => {
  it('detects rising edges for G (skills) and P (passives) without repeating while held', () => {
    const rig = createRig(true)
    const watcher = new PanelCompanionWatcher(rig.port, {
      enabled: true,
      skillsKey: 'G',
      passivesKey: 'P'
    })
    const toggles: CompanionMode[] = []
    watcher.on('toggle', (mode) => toggles.push(mode))

    // Hold G across 3 ticks -> emits only once
    rig.down.add(VK_G)
    watcher.tick()
    watcher.tick()
    watcher.tick()
    expect(toggles).toEqual(['skills'])

    // Release G, press again -> emits toggle again
    rig.down.delete(VK_G)
    watcher.tick()
    rig.down.add(VK_G)
    watcher.tick()
    expect(toggles).toEqual(['skills', 'skills'])

    // Release G, press P -> emits passives
    rig.down.delete(VK_G)
    watcher.tick()
    rig.down.add(VK_P)
    watcher.tick()
    expect(toggles).toEqual(['skills', 'skills', 'passives'])
  })

  it('blocks G and P while chat is open via Enter and re-enables once chat closes via Enter', () => {
    const rig = createRig(true)
    const watcher = new PanelCompanionWatcher(rig.port, {
      enabled: true,
      skillsKey: 'G',
      passivesKey: 'P'
    })
    const toggles: CompanionMode[] = []
    watcher.on('toggle', (mode) => toggles.push(mode))

    expect(watcher.chatOpen).toBe(false)

    // Press Enter -> chatOpen becomes true (and stays true while held)
    rig.down.add(VK_RETURN)
    watcher.tick()
    watcher.tick()
    expect(watcher.chatOpen).toBe(true)

    rig.down.delete(VK_RETURN)
    watcher.tick()

    // Typing "gg pp" while chat is open must NEVER toggle the companion
    rig.down.add(VK_G)
    watcher.tick()
    rig.down.delete(VK_G)
    watcher.tick()
    rig.down.add(VK_P)
    watcher.tick()
    rig.down.delete(VK_P)
    watcher.tick()
    expect(toggles).toEqual([])

    // Press Enter again to send chat -> chatOpen becomes false
    rig.down.add(VK_RETURN)
    watcher.tick()
    expect(watcher.chatOpen).toBe(false)
    rig.down.delete(VK_RETURN)
    watcher.tick()

    // Pressing G now toggles skills companion
    rig.down.add(VK_G)
    watcher.tick()
    expect(toggles).toEqual(['skills'])
  })

  it('resets chatOpen on Escape without falsely closing an open companion on the first Escape', () => {
    const rig = createRig(true)
    const watcher = new PanelCompanionWatcher(rig.port, {
      enabled: true,
      skillsKey: 'G',
      passivesKey: 'P'
    })
    const toggles: CompanionMode[] = []
    let closes = 0
    watcher.on('toggle', (mode) => toggles.push(mode))
    watcher.on('close', () => {
      closes += 1
    })

    // Open Skills companion
    rig.down.add(VK_G)
    watcher.tick()
    rig.down.delete(VK_G)
    watcher.tick()
    expect(toggles).toEqual(['skills'])

    // Open chat with Enter
    rig.down.add(VK_RETURN)
    watcher.tick()
    rig.down.delete(VK_RETURN)
    watcher.tick()
    expect(watcher.chatOpen).toBe(true)

    // First Esc cancels chat, leaving companion open
    rig.down.add(VK_ESCAPE)
    watcher.tick()
    expect(watcher.chatOpen).toBe(false)
    expect(closes).toBe(0)
    rig.down.delete(VK_ESCAPE)
    watcher.tick()

    // Second Esc closes the open companion
    rig.down.add(VK_ESCAPE)
    watcher.tick()
    expect(closes).toBe(1)
    rig.down.delete(VK_ESCAPE)
    watcher.tick()

    // Third Esc when already closed does NOT re-emit close
    rig.down.add(VK_ESCAPE)
    watcher.tick()
    expect(closes).toBe(1)
  })

  it('ignores Alt+Enter fullscreen toggle so it does not falsely open chat state', () => {
    const rig = createRig(true)
    const watcher = new PanelCompanionWatcher(rig.port, {
      enabled: true,
      skillsKey: 'G',
      passivesKey: 'P'
    })

    rig.down.add(VK_MENU)
    rig.down.add(VK_RETURN)
    watcher.tick()
    expect(watcher.chatOpen).toBe(false)
  })

  it('ignores G and P while Ctrl, Alt, or Shift modifiers are held (and does not fire on modifier release)', () => {
    const rig = createRig(true)
    const watcher = new PanelCompanionWatcher(rig.port, {
      enabled: true,
      skillsKey: 'G',
      passivesKey: 'P'
    })
    const toggles: CompanionMode[] = []
    watcher.on('toggle', (mode) => toggles.push(mode))

    for (const mod of [VK_CONTROL, VK_MENU, VK_SHIFT]) {
      rig.down.add(mod)
      rig.down.add(VK_G)
      watcher.tick()
      // Releasing modifier while G is still held must not fire a spurious edge
      rig.down.delete(mod)
      watcher.tick()
      rig.down.delete(VK_G)
      watcher.tick()

      rig.down.add(mod)
      rig.down.add(VK_P)
      watcher.tick()
      rig.down.clear()
      watcher.tick()
    }

    expect(toggles).toEqual([])
  })

  it('ignores G and P while PoE 2 is not foreground, resets chatOpen, and closes open companion once on focus loss', () => {
    const rig = createRig(true)
    const watcher = new PanelCompanionWatcher(rig.port, {
      enabled: true,
      skillsKey: 'G',
      passivesKey: 'P'
    })
    const toggles: CompanionMode[] = []
    let closes = 0
    watcher.on('toggle', (mode) => toggles.push(mode))
    watcher.on('close', () => {
      closes += 1
    })

    // Open companion and open chat while foreground
    rig.down.add(VK_G)
    watcher.tick()
    rig.down.delete(VK_G)
    watcher.tick()
    rig.down.add(VK_RETURN)
    watcher.tick()
    rig.down.delete(VK_RETURN)
    watcher.tick()
    expect(watcher.chatOpen).toBe(true)

    // Alt-tab away from PoE 2
    rig.foreground = false
    watcher.tick()
    expect(watcher.chatOpen).toBe(false)
    expect(closes).toBe(1)

    // Pressing G or P while unfocused must do nothing and must not re-emit close
    rig.down.add(VK_G)
    watcher.tick()
    rig.down.delete(VK_G)
    rig.down.add(VK_P)
    watcher.tick()
    expect(toggles).toEqual(['skills'])
    expect(closes).toBe(1)
  })

  it('does not emit close on focus loss when pinned is true', () => {
    const rig = createRig(true)
    const watcher = new PanelCompanionWatcher(rig.port, {
      enabled: true,
      skillsKey: 'G',
      passivesKey: 'P',
      pinned: true
    })
    let closes = 0
    watcher.on('close', () => {
      closes += 1
    })

    rig.down.add(VK_G)
    watcher.tick()
    rig.down.delete(VK_G)
    watcher.tick()

    rig.foreground = false
    watcher.tick()
    expect(closes).toBe(0)
  })

  it('syncs open state via setOpenMode so UI clicks prevent stale Esc closes and enable Esc close when opened via UI', () => {
    const rig = createRig(true)
    const watcher = new PanelCompanionWatcher(rig.port, {
      enabled: true,
      skillsKey: 'G',
      passivesKey: 'P'
    })
    let closes = 0
    watcher.on('close', () => {
      closes += 1
    })

    // Open with G, then user closes via UI click
    rig.down.add(VK_G)
    watcher.tick()
    rig.down.delete(VK_G)
    watcher.tick()

    watcher.setOpenMode(null)

    // Esc must not emit close because companion is already closed
    rig.down.add(VK_ESCAPE)
    watcher.tick()
    rig.down.delete(VK_ESCAPE)
    watcher.tick()
    expect(closes).toBe(0)

    // User opens Passives via UI click -> Esc must now emit close
    watcher.setOpenMode('passives')
    rig.down.add(VK_ESCAPE)
    watcher.tick()
    expect(closes).toBe(1)
  })

  it('supports custom single-letter and function keys and instant enable/disable via updateConfig', () => {
    const rig = createRig(true)
    const watcher = new PanelCompanionWatcher(rig.port, {
      enabled: true,
      skillsKey: 's',
      passivesKey: 'F4'
    })
    const toggles: CompanionMode[] = []
    watcher.on('toggle', (mode) => toggles.push(mode))

    // Custom keys S and F4 work
    rig.down.add(VK_S)
    watcher.tick()
    rig.down.delete(VK_S)
    watcher.tick()
    rig.down.add(VK_F4)
    watcher.tick()
    rig.down.delete(VK_F4)
    watcher.tick()
    expect(toggles).toEqual(['skills', 'passives'])

    // Default G does not fire when configured to S
    rig.down.add(VK_G)
    watcher.tick()
    rig.down.delete(VK_G)
    watcher.tick()
    expect(toggles).toEqual(['skills', 'passives'])

    // Disable instantaneously
    watcher.updateConfig({ enabled: false })
    rig.down.add(VK_S)
    watcher.tick()
    rig.down.delete(VK_S)
    watcher.tick()
    expect(toggles).toEqual(['skills', 'passives'])

    // Re-enable and rebind to G / P instantaneously
    watcher.updateConfig({ enabled: true, skillsKey: 'G', passivesKey: 'P' })
    rig.down.add(VK_G)
    watcher.tick()
    expect(toggles).toEqual(['skills', 'passives', 'skills'])
  })

  it('polls on pollMs interval between start() and stop()', () => {
    vi.useFakeTimers()
    const rig = createRig(true)
    const watcher = new PanelCompanionWatcher(rig.port, {
      enabled: true,
      skillsKey: 'G',
      passivesKey: 'P',
      pollMs: 40
    })
    const toggles: CompanionMode[] = []
    watcher.on('toggle', (mode) => toggles.push(mode))

    watcher.start()
    watcher.start() // idempotent

    rig.down.add(VK_G)
    vi.advanceTimersByTime(40)
    expect(toggles).toEqual(['skills'])

    watcher.stop()
    rig.down.delete(VK_G)
    rig.down.add(VK_P)
    vi.advanceTimersByTime(120)
    expect(toggles).toEqual(['skills'])
  })

  it('respects chatSafe: false and autoCloseOnEsc: false overrides and ignores Ctrl+Shift+Esc', () => {
    const rig = createRig(true)
    const watcher = new PanelCompanionWatcher(rig.port, {
      enabled: true,
      skillsKey: 'G',
      passivesKey: 'P',
      chatSafe: false,
      autoCloseOnEsc: false
    })
    const toggles: CompanionMode[] = []
    let closes = 0
    watcher.on('toggle', (mode) => toggles.push(mode))
    watcher.on('close', () => {
      closes += 1
    })

    // Enter does not engage chatOpen when chatSafe is false
    rig.down.add(VK_RETURN)
    watcher.tick()
    rig.down.delete(VK_RETURN)
    watcher.tick()
    expect(watcher.chatOpen).toBe(false)

    // G still opens skills
    rig.down.add(VK_G)
    watcher.tick()
    rig.down.delete(VK_G)
    watcher.tick()
    expect(toggles).toEqual(['skills'])

    // Esc does not close when autoCloseOnEsc is false
    rig.down.add(VK_ESCAPE)
    watcher.tick()
    rig.down.delete(VK_ESCAPE)
    watcher.tick()
    expect(closes).toBe(0)

    // Re-enable autoCloseOnEsc, verify Ctrl+Shift+Esc (Task Manager) does not trigger Esc close
    watcher.updateConfig({ autoCloseOnEsc: true })
    rig.down.add(VK_CONTROL)
    rig.down.add(VK_SHIFT)
    rig.down.add(VK_ESCAPE)
    watcher.tick()
    rig.down.clear()
    watcher.tick()
    expect(closes).toBe(0)

    // Plain Esc closes
    rig.down.add(VK_ESCAPE)
    watcher.tick()
    expect(closes).toBe(1)
  })

  it('keeps companion open during Exiled Exchange 2 Ctrl+D foreground handoff while blocking key edges, then closes on alt-tab to other apps', () => {
    let gameFg = true
    let ee2Fg = false
    const down = new Set<number>()
    const port: PanelKeyPort = {
      keyDown: (vk) => down.has(vk),
      isGameForeground: () => gameFg,
      shouldKeepOpen: () => gameFg || ee2Fg
    }

    const watcher = new PanelCompanionWatcher(port, {
      enabled: true,
      skillsKey: 'G',
      passivesKey: 'P'
    })
    const toggles: CompanionMode[] = []
    let closes = 0
    watcher.on('toggle', (mode) => toggles.push(mode))
    watcher.on('close', () => {
      closes += 1
    })

    // Open Skills companion in PoE 2 via G
    down.add(VK_G)
    watcher.tick()
    down.delete(VK_G)
    watcher.tick()
    expect(toggles).toEqual(['skills'])
    expect(closes).toBe(0)

    // User presses Ctrl+D inside Skills panel -> Exiled Exchange 2 takes foreground
    gameFg = false
    ee2Fg = true
    watcher.tick()
    expect(closes).toBe(0)

    // Typing G, P, or Esc inside EE2 must NOT toggle or close the companion
    for (const vk of [VK_G, VK_P, VK_ESCAPE]) {
      down.add(vk)
      watcher.tick()
      down.delete(vk)
      watcher.tick()
    }
    expect(toggles).toEqual(['skills'])
    expect(closes).toBe(0)

    // Alt-tab to browser (neither PoE 2 nor EE2 is foreground) -> companion closes once
    ee2Fg = false
    watcher.tick()
    expect(closes).toBe(1)
    watcher.tick()
    expect(closes).toBe(1)
  })

  it('rejects Enter and Escape as skillsKey or passivesKey bindings so reserved keys never trigger toggle', () => {
    const rig = createRig(true)
    const watcher = new PanelCompanionWatcher(rig.port, {
      enabled: true,
      skillsKey: 'Enter',
      passivesKey: 'Escape'
    })
    const toggles: CompanionMode[] = []
    watcher.on('toggle', (mode) => toggles.push(mode))

    rig.down.add(VK_RETURN)
    watcher.tick()
    rig.down.delete(VK_RETURN)
    watcher.tick()
    expect(watcher.chatOpen).toBe(true)

    rig.down.add(VK_ESCAPE)
    watcher.tick()
    rig.down.delete(VK_ESCAPE)
    watcher.tick()
    expect(watcher.chatOpen).toBe(false)
    expect(toggles).toEqual([])
  })
})

it('samples short Enter presses at the OCR cadence even while panels are disabled', () => {
  vi.useFakeTimers()
  const rig = createRig()
  const watcher = new PanelCompanionWatcher(rig.port, { enabled: false, skillsKey: 'G', passivesKey: 'P' })
  watcher.start()
  try {
    rig.down.add(VK_RETURN)
    vi.advanceTimersByTime(22)
    rig.down.clear()
    vi.advanceTimersByTime(22)
    expect(watcher.chatOpen).toBe(true)
    rig.down.add(VK_ESCAPE)
    vi.advanceTimersByTime(22)
    expect(watcher.chatOpen).toBe(false)
  } finally {
    watcher.stop()
  }
})

it('restores the chat guard after Alt+Tab until Enter or Esc closes chat', () => {
  const rig = createRig()
  const watcher = new PanelCompanionWatcher(rig.port, { enabled: true, skillsKey: 'G', passivesKey: 'P' })
  const toggle = vi.fn()
  watcher.on('toggle', toggle)
  rig.down.add(VK_RETURN)
  watcher.tick()
  rig.down.clear()
  rig.foreground = false
  watcher.tick()
  expect(watcher.chatOpen).toBe(false)
  rig.foreground = true
  watcher.tick()
  expect(watcher.chatOpen).toBe(true)
  rig.down.add(VK_G)
  watcher.tick()
  expect(toggle).not.toHaveBeenCalled()
  rig.down.clear()
  rig.down.add(VK_ESCAPE)
  watcher.tick()
  expect(watcher.chatOpen).toBe(false)
  rig.down.clear()
  rig.down.add(VK_G)
  watcher.tick()
  expect(toggle).toHaveBeenCalledWith('skills')
})

it('does not replay Enter or a panel key held while returning from another app', () => {
  const rig = createRig(false)
  const watcher = new PanelCompanionWatcher(rig.port, { enabled: true, skillsKey: 'G', passivesKey: 'P' })
  const toggle = vi.fn()
  watcher.on('toggle', toggle)
  watcher.tick()
  rig.down.add(VK_RETURN)
  rig.foreground = true
  watcher.tick()
  expect(watcher.chatOpen).toBe(false)
  rig.foreground = false
  rig.down.clear()
  watcher.tick()
  rig.down.add(VK_G)
  rig.foreground = true
  watcher.tick()
  expect(toggle).not.toHaveBeenCalled()
})
