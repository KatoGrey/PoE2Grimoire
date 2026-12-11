import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  defaultEe2ConfigPath,
  findHotkeyConflicts,
  normalizeHotkey,
  parseEe2ConfigJson,
  readEe2Config
} from '../src/main/ee2/config-reader'

const REAL_EE2_CONFIG = {
  overlayKey: 'Shift + Space',
  restoreClipboard: false,
  commands: [
    { text: '/hideout', hotkey: 'F5', send: true },
    { text: '/exit', hotkey: 'F9', send: true }
  ],
  windowTitle: 'Path of Exile 2',
  leagueId: 'Standard',
  widgets: [
    {
      wmType: 'price-check',
      hotkey: 'D',
      hotkeyHold: 'Alt',
      hotkeyLocked: 'Ctrl + D'
    },
    {
      wmType: 'item-check',
      hotkey: null,
      maps: {
        selectedStats: [
          { matcher: '#% maximum Player Resistances', decision: 'w--' },
          { matcher: 'Monsters reflect #% of Physical Damage', decision: 'd--' },
          { matcher: 'Area contains two Unique Bosses', decision: 'g--' },
          { matcher: 'Area has patches of Chilled Ground', decision: 's--' }
        ]
      }
    }
  ]
}

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'poe2grimoire-ee2-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('defaultEe2ConfigPath', () => {
  it('builds the standard Exiled Exchange 2 config.json path from an injected appDataDir', () => {
    const result = defaultEe2ConfigPath('C:\\Users\\Exile\\AppData\\Roaming')
    expect(result).toBe(
      join('C:\\Users\\Exile\\AppData\\Roaming', 'exiled-exchange-2', 'apt-data', 'config.json')
    )
  })

  it('uses process.env.APPDATA when appDataDir is omitted', () => {
    const original = process.env.APPDATA
    try {
      process.env.APPDATA = 'D:\\MockAppData'
      expect(defaultEe2ConfigPath()).toBe(
        join('D:\\MockAppData', 'exiled-exchange-2', 'apt-data', 'config.json')
      )
    } finally {
      if (original === undefined) delete process.env.APPDATA
      else process.env.APPDATA = original
    }
  })
})

describe('normalizeHotkey', () => {
  it('canonicalizes case, spacing around +, and function keys', () => {
    expect(normalizeHotkey('ctrl + alt + d')).toBe('Ctrl+Alt+D')
    expect(normalizeHotkey('Shift + Space')).toBe('Shift+Space')
    expect(normalizeHotkey('f6')).toBe('F6')
    expect(normalizeHotkey('  Ctrl + D  ')).toBe('Ctrl+D')
    expect(normalizeHotkey('ctrl+f7')).toBe('Ctrl+F7')
  })

  it('canonicalizes modifier order, aliases, and duplicate modifiers', () => {
    expect(normalizeHotkey('Alt + Control + d')).toBe('Ctrl+Alt+D')
    expect(normalizeHotkey('shift + ctrl + f12')).toBe('Ctrl+Shift+F12')
    expect(normalizeHotkey('option + spacebar')).toBe('Alt+Space')
    expect(normalizeHotkey('Ctrl + ctrl + d')).toBe('Ctrl+D')
  })

  it('returns empty string for blank inputs', () => {
    expect(normalizeHotkey('')).toBe('')
    expect(normalizeHotkey('   ')).toBe('')
  })

  it('normalizes literal punctuation keys consistently for conflict matching and VK mapping', () => {
    expect(normalizeHotkey('ctrl + `')).toBe('Ctrl+Backquote')
    expect(normalizeHotkey('shift + -')).toBe('Shift+Minus')
    expect(normalizeHotkey('ctrl + =')).toBe('Ctrl+Equal')
    expect(normalizeHotkey('ctrl + +')).toBe('Ctrl+Plus')
  })
})

describe('parseEe2ConfigJson', () => {
  it('parses the real Exiled Exchange 2 config.json schema accurately', () => {
    const configPath = 'C:\\Users\\Exile\\AppData\\Roaming\\exiled-exchange-2\\apt-data\\config.json'
    const summary = parseEe2ConfigJson(REAL_EE2_CONFIG, configPath, 1_700_000_000_000)

    expect(summary).not.toBeNull()
    expect(summary).toEqual({
      configPath,
      leagueId: 'Standard',
      windowTitle: 'Path of Exile 2',
      overlayKey: 'Shift+Space',
      priceCheckHotkeys: ['Alt+D', 'Ctrl+D'],
      hotkeys: ['Shift+Space', 'Alt+D', 'Ctrl+D', 'F5', 'F9'],
      restoreClipboard: false,
      mapStats: [
        { matcher: '#% maximum Player Resistances', decision: 'warning', raw: 'w--' },
        { matcher: 'Monsters reflect #% of Physical Damage', decision: 'danger', raw: 'd--' },
        { matcher: 'Area contains two Unique Bosses', decision: 'desirable', raw: 'g--' },
        { matcher: 'Area has patches of Chilled Ground', decision: 'seen', raw: 's--' }
      ],
      loadedAt: 1_700_000_000_000
    })
  })

  it('handles restoreClipboard: true and price-check Auto-hide / null hotkeyHold cleanly', () => {
    const summary = parseEe2ConfigJson(
      {
        overlayKey: 'Shift + Space',
        restoreClipboard: true,
        widgets: [
          {
            wmType: 'price-check',
            hotkey: 'D',
            hotkeyHold: 'Auto-hide',
            hotkeyLocked: 'Alt + Ctrl + D'
          },
          {
            wmType: 'stash-search',
            hotkey: 'ctrl + f'
          }
        ],
        commands: [{ text: '/hideout', hotkey: null, send: true }]
      },
      '/tmp/config.json',
      1234
    )

    expect(summary).not.toBeNull()
    expect(summary!.restoreClipboard).toBe(true)
    expect(summary!.priceCheckHotkeys).toEqual(['D', 'Ctrl+Alt+D'])
    expect(summary!.hotkeys).toEqual(['Shift+Space', 'D', 'Ctrl+Alt+D', 'Ctrl+F'])
  })

  it('deduplicates when hotkey already includes hotkeyHold', () => {
    const summary = parseEe2ConfigJson(
      {
        widgets: [
          {
            wmType: 'price-check',
            hotkey: 'Alt + D',
            hotkeyHold: 'Alt',
            hotkeyLocked: 'Alt + D'
          }
        ]
      },
      '/tmp/config.json',
      100
    )

    expect(summary!.priceCheckHotkeys).toEqual(['Alt+D'])
    expect(summary!.hotkeys).toEqual(['Alt+D'])
  })

  it('maps unknown or empty map decision codes safely to seen and ignores entries without matcher', () => {
    const summary = parseEe2ConfigJson(
      {
        widgets: [
          {
            wmType: 'item-check',
            maps: {
              selectedStats: [
                { matcher: 'Some mod', decision: '---' },
                { matcher: 'Another mod', decision: 'D--' },
                { matcher: '', decision: 'd--' },
                { decision: 'w--' }
              ]
            }
          }
        ]
      },
      '/tmp/config.json',
      100
    )

    expect(summary!.mapStats).toEqual([
      { matcher: 'Some mod', decision: 'seen', raw: '---' },
      { matcher: 'Another mod', decision: 'danger', raw: 'D--' }
    ])
  })

  it('returns null for non-object JSON payloads', () => {
    expect(parseEe2ConfigJson(null, 'x')).toBeNull()
    expect(parseEe2ConfigJson(undefined, 'x')).toBeNull()
    expect(parseEe2ConfigJson([], 'x')).toBeNull()
    expect(parseEe2ConfigJson('not-an-object', 'x')).toBeNull()
    expect(parseEe2ConfigJson(42, 'x')).toBeNull()
  })
})

describe('readEe2Config', () => {
  it('reads and parses a valid config.json file from disk (including UTF-8 BOM)', () => {
    const dir = makeTempDir()
    const filePath = join(dir, 'config.json')
    writeFileSync(filePath, '\uFEFF' + JSON.stringify(REAL_EE2_CONFIG), 'utf8')

    const result = readEe2Config(filePath)
    expect(result).not.toBeNull()
    expect(result!.configPath).toBe(filePath)
    expect(result!.leagueId).toBe('Standard')
    expect(result!.priceCheckHotkeys).toEqual(['Alt+D', 'Ctrl+D'])
    expect(result!.mapStats).toHaveLength(4)
  })

  it('returns null cleanly when the config file does not exist', () => {
    const dir = makeTempDir()
    expect(readEe2Config(join(dir, 'missing-config.json'))).toBeNull()
  })

  it('returns null cleanly when the config file contains corrupt JSON', () => {
    const dir = makeTempDir()
    const filePath = join(dir, 'corrupt.json')
    writeFileSync(filePath, '{ "overlayKey": "Shift + Space", broken json', 'utf8')

    expect(readEe2Config(filePath)).toBeNull()
  })
})

describe('findHotkeyConflicts', () => {
  const ee2 = parseEe2ConfigJson(REAL_EE2_CONFIG, 'config.json', 1000)!

  it('returns empty array when EE2 config is null', () => {
    expect(findHotkeyConflicts({ toggleCodex: 'Ctrl+D' }, null)).toEqual([])
  })

  it('reports zero conflicts for default PoE2Grimoire hotkeys against default EE2 config', () => {
    const conflicts = findHotkeyConflicts(
      {
        toggleCodex: 'F6',
        toggleHud: 'F7',
        openSearch: 'Shift+F6',
        togglePeek: 'Ctrl+F7'
      },
      ee2
    )
    expect(conflicts).toEqual([])
  })

  it('detects normalized hotkey conflicts across price-check, overlay, and command keys', () => {
    const conflicts = findHotkeyConflicts(
      {
        toggleCodex: 'ctrl + d',
        toggleHud: 'SHIFT + SPACE',
        openSearch: 'f5',
        togglePeek: 'alt + d',
        emptyAction: '   '
      },
      ee2
    )

    expect(conflicts).toHaveLength(4)
    expect(conflicts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ grimoireAction: 'toggleCodex', hotkey: 'Ctrl+D' }),
        expect.objectContaining({ grimoireAction: 'toggleHud', hotkey: 'Shift+Space' }),
        expect.objectContaining({ grimoireAction: 'openSearch', hotkey: 'F5' }),
        expect.objectContaining({ grimoireAction: 'togglePeek', hotkey: 'Alt+D' })
      ])
    )
    for (const conflict of conflicts) {
      expect(conflict.ee2Label.length).toBeGreaterThan(0)
    }
    const priceConflict = conflicts.find((c) => c.grimoireAction === 'toggleCodex')!
    const overlayConflict = conflicts.find((c) => c.grimoireAction === 'toggleHud')!
    expect(priceConflict.ee2Label.toLowerCase()).toContain('price')
    expect(overlayConflict.ee2Label.toLowerCase()).toContain('overlay')
  })
})
