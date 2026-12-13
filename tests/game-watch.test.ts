import { afterEach, describe, expect, it, vi } from 'vitest'
import { GameWatcher } from '../src/main/game-watch'
import type { Rect, Win32 } from '../src/main/win32'

const stream = 100n
const own = 200n
const local = 300n
const other = 400n
const exchange = 500n
const second = 600n
const ownPid = 1234

function desktop(enabled?: boolean) {
  const state = {
    fg: stream,
    pid: 10,
    title: 'Path of Exile 2 on GeForce NOW' as string | null,
    image: 'C:\\Program Files\\NVIDIA Corporation\\GeForceNOW.exe' as string | null,
    client: { x: -1920, y: 50, width: 1920, height: 1080 } as Rect | null,
    minimized: false,
    localRunning: false
  }
  const api = {
    foregroundWindow: () => state.fg,
    windowPid: (hwnd: bigint) => {
      if (hwnd === own) return ownPid
      if (hwnd === stream || hwnd === second) return state.pid
      return Number(hwnd)
    },
    findGameWindow: () => (state.localRunning ? local : 0n),
    processImage: (pid: number) => {
      if (pid === ownPid) return 'PoE2Grimoire.exe'
      if (pid === Number(local)) return 'PathOfExileSteam.exe'
      if (pid === Number(other)) return 'msedge.exe'
      if (pid === Number(exchange)) return 'Exiled Exchange 2.exe'
      return state.image
    },
    windowTitle: vi.fn((_hwnd: bigint) => state.title),
    clientRect: vi.fn((_hwnd: bigint) => state.client),
    windowRect: () => ({ x: 0, y: 0, width: 2560, height: 1440 }),
    isIconic: (hwnd: bigint) => hwnd === stream && state.minimized,
    setForeground: vi.fn((_hwnd: bigint) => true),
    keyDown: () => false,
    clipboardSequenceNumber: () => 0,
    readClipboardText: () => ''
  } satisfies Win32
  const watcher = new GameWatcher(api, { ownPid, geForceNow: enabled })
  return { watcher, state, api }
}

afterEach(() => vi.useRealTimers())

describe('Opt-in GeForce NOW window targeting', () => {
  it('ignores even a named native stream until enabled, and detaches immediately when disabled', () => {
    const { watcher, api } = desktop()
    watcher.poll()
    expect(watcher.status().running).toBe(false)
    expect(api.windowTitle).not.toHaveBeenCalled()
    expect(watcher.bindGeForceNow()).toBe(false)
    watcher.setGeForceNow(true)
    expect(watcher.status().cloud).toBe('detected')
    watcher.setGeForceNow(false)
    expect(watcher.status().running).toBe(false)
    expect(watcher.status().cloud).toBeUndefined()
    expect(watcher.isGameForeground()).toBe(false)
    expect(watcher.focusGame()).toBe(false)
  })

  it.each(['msedge.exe', 'chrome.exe', 'GeForceNOWHelper.exe', 'GeForceNOW.exe.bak', 'Discord.exe', null])(
    'never reads titles or client rectangles for %s',
    (image) => {
      const { watcher, state, api } = desktop(true)
      state.image = image
      watcher.poll()
      expect(watcher.status().cloud).toBeUndefined()
      expect(watcher.bindGeForceNow()).toBe(false)
      expect(watcher.isGameForeground()).toBe(false)
      expect(api.windowTitle).not.toHaveBeenCalled()
      expect(api.clientRect).not.toHaveBeenCalled()
    }
  )

  it.each([
    'Path of Exile 2',
    'NVIDIA GeForce NOW - Path of Exile 2',
    'Path of Exile 2 (Steam) on GeForce NOW'
  ])('recognizes native title %s without clipboard permission', (title) => {
    const { watcher, state } = desktop(true)
    state.image = 'C:/Nvidia/GEFORCENOWSTREAMER.EXE'
    state.title = title
    watcher.poll()
    expect(watcher.status()).toMatchObject({
      running: true,
      foreground: true,
      cloud: 'detected',
      gameRect: state.client
    })
    expect(watcher.isGameForeground()).toBe(true)
    expect(watcher.isClipboardTargetActive()).toBe(false)
    state.fg = exchange
    watcher.poll()
    expect(watcher.isGameForeground()).toBe(false)
    expect(watcher.isClipboardTargetActive()).toBe(false)
  })

  it.each([
    'Path of Exile on GeForce NOW',
    'Path of Exile 20 on GeForce NOW',
    'Path of Exile 2 - Discord',
    'Path of Exile 2 on GeForce NOW - Chat',
    'Another Game on GeForce NOW',
    'Home | NVIDIA GeForce NOW',
    '',
    null
  ])('denies other games, chats and unknown titles (%s), including manual binding', (title) => {
    const { watcher, state } = desktop(true)
    state.title = title
    watcher.poll()
    expect(watcher.status().running).toBe(false)
    expect(watcher.status().cloud).toBeUndefined()
    expect(watcher.bindGeForceNow()).toBe(false)
    expect(watcher.isGameForeground()).toBe(false)
  })

  it('authorizes the exact foreground stream handle for OCR across action-time focus changes', () => {
    const { watcher, state } = desktop(true)
    watcher.poll()
    expect(watcher.streamHandle()).toBe(stream)
    state.fg = second
    expect(watcher.streamHandle()).toBe(0n)
    state.fg = stream
    state.title = 'GeForce NOW'
    expect(watcher.streamHandle()).toBe(0n)
    watcher.poll()
    expect(watcher.streamHandle()).toBe(0n)
    expect(watcher.bindGeForceNow()).toBe(true)
    expect(watcher.streamHandle()).toBe(stream)
    state.fg = local
    watcher.poll()
    expect(watcher.isGameForeground()).toBe(true)
    expect(watcher.streamHandle()).toBe(0n)
  })

  it('tracks client coordinates on a second monitor, with fresh checks between polls', () => {
    const { watcher, state } = desktop(true)
    const changes = vi.fn()
    watcher.on('change', changes)
    watcher.poll()
    expect(watcher.status().gameRect).toEqual(state.client)
    state.client = { x: 420, y: 220, width: 1280, height: 720 }
    expect(watcher.isGameForeground()).toBe(false)
    watcher.poll()
    watcher.poll()
    expect(changes).toHaveBeenCalledTimes(2)
    expect(watcher.status().gameRect).toEqual(state.client)
    expect(watcher.isGameForeground()).toBe(true)
    state.minimized = true
    expect(watcher.isGameForeground()).toBe(false)
    watcher.poll()
    expect(watcher.status().gameRect).toBeUndefined()
    expect(watcher.status().foreground).toBe(false)
    expect(watcher.focusGame()).toBe(false)
  })

  it('discards permission as soon as the stream changes game on the same PID and window', () => {
    const { watcher, state, api } = desktop(true)
    watcher.poll()
    state.title = 'Another Game on GeForce NOW'
    expect(watcher.isGameForeground()).toBe(false)
    state.fg = own
    expect(watcher.focusGame()).toBe(false)
    expect(api.setForeground).not.toHaveBeenCalled()
    watcher.poll()
    expect(watcher.status().running).toBe(false)
  })

  it('requires another poll after a named window is replaced, even on repeated action checks', () => {
    const { watcher, state } = desktop(true)
    watcher.poll()
    state.pid++
    expect(watcher.isGameForeground()).toBe(false)
    expect(watcher.isGameForeground()).toBe(false)
    expect(watcher.focusGame()).toBe(false)
    watcher.poll()
    expect(watcher.isGameForeground()).toBe(true)
  })

  it('tracks the foreground local client even with a previously active stream', () => {
    const { watcher, state } = desktop(true)
    state.localRunning = true
    watcher.poll()
    expect(watcher.status().cloud).toBe('detected')
    state.fg = local
    watcher.poll()
    expect(watcher.status().cloud).toBeUndefined()
    expect(watcher.status().gameRect?.x).toBe(0)
    expect(watcher.isGameForeground()).toBe(true)
    expect(watcher.isClipboardTargetActive()).toBe(true)
    state.fg = exchange
    watcher.poll()
    expect(watcher.isClipboardTargetActive()).toBe(true)
  })
})

describe('Generic GeForce NOW session binding', () => {
  function candidate() {
    const d = desktop(true)
    d.state.title = 'NVIDIA GeForce NOW'
    d.watcher.poll()
    return d
  }

  it('requires a deliberate bind from Grimoire, can return focus, then releases immediately', () => {
    const { watcher, state, api } = candidate()
    expect(watcher.status()).toMatchObject({ running: false, foreground: false, cloud: 'candidate' })
    expect(watcher.isGameForeground()).toBe(false)
    expect(watcher.focusGame()).toBe(false)
    state.fg = own
    watcher.poll()
    expect(watcher.bindGeForceNow()).toBe(true)
    expect(watcher.status()).toMatchObject({ running: true, foreground: false, cloud: 'bound' })
    expect(watcher.focusGame()).toBe(true)
    expect(api.setForeground).toHaveBeenCalledWith(stream)
    state.fg = stream
    watcher.poll()
    expect(watcher.isGameForeground()).toBe(true)
    expect(watcher.isClipboardTargetActive()).toBe(false)
    watcher.unbindGeForceNow()
    expect(watcher.status().cloud).toBe('candidate')
    expect(watcher.isGameForeground()).toBe(false)
  })

  it('retains a link across Alt+Tab while refusing reads until the original stream is restored', () => {
    const { watcher, state } = candidate()
    state.fg = own
    state.minimized = true
    expect(watcher.bindGeForceNow()).toBe(true)
    expect(watcher.status().gameRect).toBeUndefined()
    expect(watcher.isGameForeground()).toBe(false)
    expect(watcher.focusGame()).toBe(false)
    state.fg = stream
    state.minimized = false
    watcher.poll()
    expect(watcher.isGameForeground()).toBe(true)
    state.fg = other
    expect(watcher.isGameForeground()).toBe(false)
    watcher.poll()
    expect(watcher.status().cloud).toBe('bound')
    state.title = 'Another Game on GeForce NOW'
    watcher.poll()
    expect(watcher.status().cloud).toBeUndefined()
    expect(watcher.focusGame()).toBe(false)
  })

  it('expires a candidate after one minute out of the foreground', () => {
    vi.useFakeTimers()
    const { watcher, state } = candidate()
    state.fg = own
    vi.advanceTimersByTime(61000)
    expect(watcher.bindGeForceNow()).toBe(false)
    watcher.poll()
    expect(watcher.status().cloud).toBeUndefined()
  })

  it('rejects binding while focus is on another app, or when the title or process changed', () => {
    const { watcher, state } = candidate()
    state.fg = other
    expect(watcher.bindGeForceNow()).toBe(false)
    state.fg = own
    state.pid++
    expect(watcher.bindGeForceNow()).toBe(false)
    state.title = 'Another Game on GeForce NOW'
    expect(watcher.bindGeForceNow()).toBe(false)
  })

  it.each(['pid', 'hwnd', 'title', 'image', 'rect', 'disabled', 'error'])(
    'revokes an explicit bind on %s change without transferring approval',
    (change) => {
      const { watcher, state, api } = candidate()
      expect(watcher.bindGeForceNow()).toBe(true)
      if (change === 'pid') state.pid++
      if (change === 'hwnd') state.fg = second
      if (change === 'title') state.title = 'GeForce NOW'
      if (change === 'image') state.image = 'chrome.exe'
      if (change === 'rect') state.client = null
      if (change === 'disabled') watcher.setGeForceNow(false)
      if (change === 'error')
        api.windowTitle.mockImplementation(() => {
          throw new Error('window closed')
        })
      expect(watcher.isGameForeground()).toBe(false)
      watcher.poll()
      expect(watcher.status().running).toBe(false)
      expect(watcher.status().cloud).not.toBe('bound')
    }
  )

  it('does not bind a tiny utility window', () => {
    const { watcher, state } = candidate()
    state.client = { x: 10, y: 10, width: 120, height: 30 }
    expect(watcher.bindGeForceNow()).toBe(false)
    watcher.poll()
    expect(watcher.status().cloud).toBeUndefined()
  })
})
describe('local foreground hot paths', () => {
  it('avoids desktop-wide searches between polls but checks the live foreground and its owner', () => {
    const { watcher, state, api } = desktop()
    state.fg = local
    state.localRunning = true
    const search = vi.spyOn(api, 'findGameWindow')
    watcher.poll()
    for (let i = 0; i < 50; i++) {
      expect(watcher.isGameForeground()).toBe(true)
      expect(watcher.isClipboardTargetActive()).toBe(true)
    }
    expect(search).toHaveBeenCalledTimes(1)
    state.fg = other
    expect(watcher.isGameForeground()).toBe(false)
    expect(watcher.isClipboardTargetActive()).toBe(false)
    state.fg = exchange
    expect(watcher.isClipboardTargetActive()).toBe(true)
    state.fg = local
    vi.spyOn(api, 'windowPid').mockReturnValue(Number(other))
    expect(watcher.isGameForeground()).toBe(false)
    expect(watcher.isClipboardTargetActive()).toBe(false)
  })
})

describe('Opt-in Browser GeForce NOW targeting', () => {
  function browserDesktop(geForceNow = true, geForceNowBrowser = true) {
    const d = desktop(geForceNow)
    d.state.image = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
    d.state.title = 'Path of Exile 2 on GeForce NOW - Google Chrome'
    const watcher = new GameWatcher(d.api, { ownPid, geForceNow, geForceNowBrowser })
    return { ...d, watcher }
  }

  it('rejects browser GeForce NOW windows when geForceNowBrowser is false', () => {
    const { watcher, api } = browserDesktop(true, false)
    watcher.poll()
    expect(watcher.status().cloud).toBeUndefined()
    expect(watcher.status().running).toBe(false)
    expect(watcher.bindGeForceNow()).toBe(false)
    expect(api.windowTitle).not.toHaveBeenCalled()
    expect(api.clientRect).not.toHaveBeenCalled()
  })

  it.each([
    ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'Path of Exile 2 on GeForce NOW - Google Chrome'],
    ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'GeForce NOW - Microsoft Edge'],
    ['C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe', 'NVIDIA GeForce NOW — Brave'],
    ['C:\\Users\\me\\AppData\\Local\\Programs\\Opera\\opera.exe', 'Path of Exile 2 (Steam) on GeForce NOW - Opera'],
    ['C:\\Program Files\\Mozilla Firefox\\firefox.exe', 'NVIDIA GeForce NOW - Mozilla Firefox']
  ])('detects %s (%s) strictly as candidate and requires explicit per-HWND bind', (image, title) => {
    const { watcher, state } = browserDesktop(true, true)
    state.image = image
    state.title = title
    watcher.poll()
    // Browser tabs MUST NEVER auto-activate without explicit per-HWND confirmation
    expect(watcher.status()).toMatchObject({ running: false, foreground: false, cloud: 'candidate' })
    expect(watcher.isGameForeground()).toBe(false)
    expect(watcher.streamHandle()).toBe(0n)
    expect(watcher.isBrowserStream()).toBe(false)

    // User switches to Grimoire and confirms bind
    state.fg = own
    watcher.poll()
    expect(watcher.bindGeForceNow()).toBe(true)
    expect(watcher.status()).toMatchObject({ running: true, foreground: false, cloud: 'bound' })

    // User returns to the confirmed browser GeForce NOW window
    state.fg = stream
    watcher.poll()
    expect(watcher.isGameForeground()).toBe(true)
    expect(watcher.streamHandle()).toBe(stream)
    expect(watcher.isBrowserStream()).toBe(true)
    expect(watcher.isClipboardTargetActive()).toBe(false)
  })

  it.each([
    'Path of Exile 2 - YouTube - Google Chrome',
    'Maxroll Path of Exile 2 Build Guide - Google Chrome',
    'GeForce NOW Review - YouTube - Google Chrome',
    'Path of Exile 2 on GeForce NOW - Reddit - Google Chrome',
    'Path of Exile 2 - Google Chrome',
    'Another Game on GeForce NOW - Google Chrome',
    'Google - Google Chrome'
  ])('rejects non-GeForce-NOW browser tab %s even when geForceNowBrowser is enabled', (title) => {
    const { watcher, state } = browserDesktop(true, true)
    state.title = title
    watcher.poll()
    expect(watcher.status().cloud).toBeUndefined()
    expect(watcher.status().running).toBe(false)
    expect(watcher.bindGeForceNow()).toBe(false)
  })

  it('revokes a bound browser session immediately when user switches tabs or disables browser opt-in', () => {
    const { watcher, state } = browserDesktop(true, true)
    watcher.poll()
    state.fg = own
    expect(watcher.bindGeForceNow()).toBe(true)
    state.fg = stream
    watcher.poll()
    expect(watcher.isGameForeground()).toBe(true)
    expect(watcher.isBrowserStream()).toBe(true)

    // Switching browser tab changes window title -> immediately revokes
    state.title = 'Maxroll PoE 2 Builds - Google Chrome'
    expect(watcher.isGameForeground()).toBe(false)
    expect(watcher.streamHandle()).toBe(0n)
    watcher.poll()
    expect(watcher.status().running).toBe(false)
    expect(watcher.status().cloud).toBeUndefined()

    // Re-bind, then toggle geForceNowBrowser off -> detaches browser while keeping desktop GFN enabled
    state.title = 'Path of Exile 2 on GeForce NOW - Google Chrome'
    watcher.poll()
    state.fg = own
    expect(watcher.bindGeForceNow()).toBe(true)
    state.fg = stream
    watcher.poll()
    expect(watcher.isBrowserStream()).toBe(true)

    watcher.setGeForceNowBrowser(false)
    expect(watcher.status().running).toBe(false)
    expect(watcher.status().cloud).toBeUndefined()
    expect(watcher.isBrowserStream()).toBe(false)
  })

  it('keeps a bound GeForce NOW session alive when Alt+Tabbing to an unrelated browser window', () => {
    const edgeHwnd = stream
    const youtubeHwnd = second
    const edgePid = 10
    const chromePid = 20
    const state = {
      fg: edgeHwnd,
      edgeTitle: 'Path of Exile 2 on GeForce NOW - Microsoft Edge',
      chromeTitle: 'YouTube - Google Chrome',
      edgeClient: { x: 0, y: 0, width: 1920, height: 1080 } as Rect | null
    }
    const api = {
      foregroundWindow: () => state.fg,
      windowPid: (hwnd: bigint) => {
        if (hwnd === own) return ownPid
        if (hwnd === edgeHwnd) return edgePid
        if (hwnd === youtubeHwnd) return chromePid
        return Number(hwnd)
      },
      findGameWindow: () => 0n,
      processImage: (pid: number) => {
        if (pid === ownPid) return 'PoE2Grimoire.exe'
        if (pid === edgePid) return 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
        if (pid === chromePid) return 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
        return null
      },
      windowTitle: vi.fn((hwnd: bigint) => (hwnd === edgeHwnd ? state.edgeTitle : state.chromeTitle)),
      clientRect: vi.fn((hwnd: bigint) => (hwnd === edgeHwnd ? state.edgeClient : { x: 0, y: 0, width: 1280, height: 720 })),
      windowRect: () => ({ x: 0, y: 0, width: 1920, height: 1080 }),
      isIconic: () => false,
      setForeground: vi.fn(() => true),
      keyDown: () => false,
      clipboardSequenceNumber: () => 0,
      readClipboardText: () => ''
    } satisfies Win32

    const watcher = new GameWatcher(api, { ownPid, geForceNow: true, geForceNowBrowser: true })
    watcher.poll()
    expect(watcher.status().cloud).toBe('candidate')

    // Bind Edge GeForce NOW window
    state.fg = own
    watcher.poll()
    expect(watcher.bindGeForceNow()).toBe(true)
    expect(watcher.status().cloud).toBe('bound')

    // Alt+Tab to unrelated Chrome YouTube window — binding MUST survive!
    state.fg = youtubeHwnd
    watcher.poll()
    expect(watcher.status()).toMatchObject({ running: true, foreground: false, cloud: 'bound' })
    expect(watcher.isGameForeground()).toBe(false)

    // Alt+Tab back to Edge GeForce NOW — immediately active again without re-linking
    state.fg = edgeHwnd
    watcher.poll()
    expect(watcher.status()).toMatchObject({ running: true, foreground: true, cloud: 'bound' })
    expect(watcher.isGameForeground()).toBe(true)
    expect(watcher.isBrowserStream()).toBe(true)

    // Switching tab on the SAME Edge HWND MUST still revoke immediately
    state.edgeTitle = 'Maxroll PoE 2 - Microsoft Edge'
    watcher.poll()
    expect(watcher.status().running).toBe(false)
    expect(watcher.status().cloud).toBeUndefined()
  })
})
