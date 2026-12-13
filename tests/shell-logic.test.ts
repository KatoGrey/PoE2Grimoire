import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { parseMaxrollPoe2Url } from '@shared/maxroll-url'
import { DEFAULT_CHARACTER, DEFAULT_SETTINGS, type GuideDoc, type LibraryEntry, type Settings } from '@shared/types'
import type { Ee2ConfigSummary, ParsedEquipment, PassiveTreeViewModel } from '@shared/poe2-types'

vi.mock('electron', () => ({
  app: { getPath: () => tmpdir(), getVersion: () => '0.1.0', isPackaged: false },
  BrowserWindow: class {},
  Menu: { buildFromTemplate: () => ({ popup: () => undefined }) },
  Tray: class {},
  nativeImage: { createFromPath: () => ({ isEmpty: () => true }) },
  WebContentsView: class {},
  clipboard: { readText: vi.fn(), writeText: vi.fn() },
  dialog: { showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  globalShortcut: { register: vi.fn(), unregister: vi.fn() },
  ipcMain: { handle: vi.fn() },
  screen: {},
  session: { fromPartition: vi.fn() },
  shell: { openExternal: vi.fn() }
}))

import { bubblePlacement } from '../src/main/windows/bubble'
import { isOwnRendererUrl } from '../src/main/windows/codex'
import { companionBounds, companionRoom } from '../src/main/windows/companion'
import { applyHudIgnoreMouseEvents } from '../src/main/windows/hud'
import { mainDir } from '../src/main/paths'
import { normalizeSettings, patchSettings } from '../src/main/settings'
import { Library, sanitizeImportedDoc } from '../src/main/library'
import { isAllowedPoe2Url, matchGameDataKind } from '../src/main/web/pane'
import { shouldBlock } from '../src/main/web/blocker'
import { HotkeyManager, findAllEe2Conflicts, type GlobalShortcutLike } from '../src/main/hotkeys'
import { GameWatcher, isEe2Image, isGameImage } from '../src/main/game-watch'
import type { Win32 } from '../src/main/win32'
import {
  PoE2GrimoireApp,
  computePassiveCompanionSteps,
  normalizeMaxrollUrlInput,
  recomputeCharacterFromEquipped,
  reconcileFollowing
} from '../src/main/app'
import { devCspPlugin, relaxDevCsp, releasesPage } from '../electron.vite.config'

function makeGuideDoc(overrides: Partial<GuideDoc> = {}): GuideDoc {
  return {
    key: 'guide:spark-stormweaver',
    url: 'https://maxroll.gg/poe2/build-guides/spark-stormweaver',
    slug: 'spark-stormweaver',
    title: 'Spark Stormweaver Guide',
    className: 'Sorceress',
    ascendancy: 'Stormweaver',
    tags: ['Endgame', 'Mapping'],
    patch: '0.2.0',
    toc: [{ id: 'skills', title: 'Skills' }],
    plannerId: 'abc123',
    defaultVariant: 1,
    profile: {
      id: 'abc123',
      name: 'Spark Stormweaver',
      class: 'Sorceress',
      ascendancy: 'Stormweaver',
      data: {
        activeProfile: 1,
        profiles: [
          { name: 'Campaign', level: 45, class: 'Sorceress', ascendancy: 'Stormweaver' },
          { name: 'Endgame', level: 92, class: 'Sorceress', ascendancy: 'Stormweaver' },
          { name: 'Hidden Draft', level: 95, hidden: true }
        ],
        items: {}
      }
    },
    capturedAt: 1_700_000_000_000,
    source: 'page',
    ...overrides
  }
}

describe('bubblePlacement', () => {
  const area = { x: 0, y: 0, width: 1920, height: 1080 }
  const size = { width: 340, height: 220 }

  it('places ctrl-c bubble right of cursor on right half and left of cursor on left half', () => {
    const rightHalf = bubblePlacement({ x: 1200, y: 500 }, area, size, 'ctrl-c')
    expect(rightHalf.side).toBe('right')
    expect(rightHalf.x).toBeGreaterThan(1200)
    expect(rightHalf.x + size.width).toBeLessThanOrEqual(area.width)

    const leftHalf = bubblePlacement({ x: 600, y: 500 }, area, size, 'ctrl-c')
    expect(leftHalf.side).toBe('left')
    expect(leftHalf.x + size.width).toBeLessThan(600)
    expect(leftHalf.x).toBeGreaterThanOrEqual(0)
  })

  it('uses wider clearance (gap >= 34) on ee2-ctrl-d when room exists on the opposite side', () => {
    const ctrlC = bubblePlacement({ x: 1200, y: 500 }, area, size, 'ctrl-c')
    const ee2 = bubblePlacement({ x: 1200, y: 500 }, area, size, 'ee2-ctrl-d')
    expect(ee2.side).toBe('right')
    expect(ee2.x - 1200).toBe(34)
    expect(ee2.x).toBeGreaterThan(ctrlC.x)

    const ee2Left = bubblePlacement({ x: 600, y: 500 }, area, size, 'ee2-ctrl-d')
    expect(ee2Left.side).toBe('left')
    expect(600 - (ee2Left.x + size.width)).toBe(34)
  })

  it('avoids EE2 center-facing popup (~460px) when ee2-ctrl-d cursor is cramped near screen edges', () => {
    // Cursor near far-right edge (inventory): EE2 opens to the left of cursor (~[1390, 1850])
    const nearRightEdge = bubblePlacement({ x: 1850, y: 500 }, area, size, 'ee2-ctrl-d')
    expect(nearRightEdge.side).toBe('left')
    expect(nearRightEdge.x + size.width).toBeLessThanOrEqual(1850 - 460)
    expect(nearRightEdge.x).toBeGreaterThanOrEqual(area.x)

    // Cursor near far-left edge (stash): EE2 opens to the right of cursor (~[80, 540])
    const nearLeftEdge = bubblePlacement({ x: 80, y: 500 }, area, size, 'ee2-ctrl-d')
    expect(nearLeftEdge.side).toBe('right')
    expect(nearLeftEdge.x).toBeGreaterThanOrEqual(80 + 460)
    expect(nearLeftEdge.x + size.width).toBeLessThanOrEqual(area.x + area.width)
  })

  it('strictly clamps inside area bounds even on cramped/offset displays and top/bottom edges', () => {
    const offsetArea = { x: 1920, y: 100, width: 800, height: 600 }
    for (const source of ['ctrl-c', 'ee2-ctrl-d'] as const) {
      for (const cursor of [
        { x: 1930, y: 105 },
        { x: 2710, y: 695 },
        { x: 2320, y: 400 }
      ]) {
        const placed = bubblePlacement(cursor, offsetArea, size, source)
        expect(placed.x).toBeGreaterThanOrEqual(offsetArea.x)
        expect(placed.x + size.width).toBeLessThanOrEqual(offsetArea.x + offsetArea.width)
        expect(placed.y).toBeGreaterThanOrEqual(offsetArea.y)
        expect(placed.y + size.height).toBeLessThanOrEqual(offsetArea.y + offsetArea.height)
      }
    }
  })
})

describe('companionBounds', () => {
  it('constrains drawer height in CSS pixels even in a short scaled stream',()=>{
    expect(companionRoom(720,1.5)).toBe(480)
    expect(companionRoom(1392,1.35)).toBe(760)
    expect(companionRoom(348,1.4)).toBe(248)
    expect(companionRoom(600,0)).toBe(600)
  })
  const area = { x: 0, y: 0, width: 2560, height: 1440 }
  const size = { width: 360, height: 520 }

  it('docks cleanly on the right edge with 24px margin by default', () => {
    const rect = companionBounds(area, size, { side: 'right' })
    expect(rect.x).toBe(2560 - 360 - 24)
    expect(rect.width).toBe(360)
    expect(rect.height).toBe(520)
    expect(rect.y).toBeGreaterThanOrEqual(area.y + 24)
    expect(rect.y + rect.height).toBeLessThanOrEqual(area.y + area.height)
  })

  it('docks on the left edge when side is left and clamps custom coordinates inside area', () => {
    const left = companionBounds(area, size, { side: 'left' })
    expect(left.x).toBe(24)

    const clamped = companionBounds(area, size, { side: 'right', x: 9999, y: -500 })
    expect(clamped.x).toBe(2560 - 360)
    expect(clamped.y).toBe(0)
  })
})

describe('normalizeSettings & patchSettings', () => {
  it('preserves EE2-safe default hotkeys and Wraeclast defaults on empty input', () => {
    const s = normalizeSettings({})
    expect(s.hotkeys).toEqual({
      workspace: 'Ctrl+F6',
      toggleCodex: 'F6',
      toggleHud: 'F7',
      openSearch: 'Shift+F6',
      togglePeek: 'Ctrl+F7'
    })
    expect(s.accent).toBe('exalted')
    expect(s.companion.skillsKey).toBe('G')
    expect(s.companion.passivesKey).toBe('P')
    expect(s.ee2.enabled).toBe(true)
    expect(s.ee2.watchClipboard).toBe(true)
    expect(s.ee2.bubbleDurationMs).toBe(DEFAULT_SETTINGS.ee2.bubbleDurationMs)
  })

  it('clamps numeric bounds and sanitizes invalid enum values', () => {
    const s = normalizeSettings({
      panelWidth: 9999,
      panelOpacity: 0.1,
      uiScale: 5,
      panelGapTop: 0.9,
      panelGapBottom: -1,
      fadeWhilePlaying: 0.05,
      peekOpacity: 2,
      accent: 'not-a-theme' as never,
      hud: { enabled: true, opacity: 0.01, width: 50, scale: 9, anchor: 'invalid' as never, locked: true },
      companion: { enabled: true, skillsKey: '', passivesKey: '  ', autoCloseOnEsc: true, chatSafe: true, side: 'right', scale: 4 },
      ee2: { enabled: true, watchClipboard: true, showItemVerdicts: true, showGemAdvisor: true, showWaystoneDanger: true, bubbleDurationMs: 100 }
    })

    expect(s.panelWidth).toBe(1100)
    expect(s.panelOpacity).toBe(0.6)
    expect(s.uiScale).toBe(1.4)
    expect(s.panelGapTop).toBe(0.4)
    expect(s.panelGapBottom).toBe(0)
    expect(s.fadeWhilePlaying).toBe(0.25)
    expect(s.peekOpacity).toBe(0.9)
    expect(s.accent).toBe('exalted')
    expect(s.hud.opacity).toBe(0.35)
    expect(s.hud.width).toBe(240)
    expect(s.hud.scale).toBe(1.6)
    expect(s.hud.anchor).toBe('left')
    expect(s.companion.skillsKey).toBe('G')
    expect(s.companion.passivesKey).toBe('P')
    expect(s.companion.scale).toBe(1.4)
    expect(s.ee2.bubbleDurationMs).toBe(3000)
  })

  it('deep-merges nested patches without clobbering sibling fields', () => {
    const base = normalizeSettings({})
    const next = patchSettings(base, {
      hotkeys: { ...base.hotkeys, toggleCodex: 'F8' },
      companion: { ...base.companion, side: 'left', scale: 1.2 },
      ee2: { ...base.ee2, showWaystoneDanger: false, bubbleDurationMs: 15000 }
    })
    expect(next.hotkeys.toggleCodex).toBe('F8')
    expect(next.hotkeys.toggleHud).toBe('F7')
    expect(next.companion.side).toBe('left')
    expect(next.companion.skillsKey).toBe('G')
    expect(next.companion.scale).toBe(1.2)
    expect(next.ee2.showWaystoneDanger).toBe(false)
    expect(next.ee2.showItemVerdicts).toBe(true)
    expect(next.ee2.bubbleDurationMs).toBe(15000)
  })

  it('clears dragged companion x/y when toggling companion.side unless explicit new coords are supplied', () => {
    const dragged = patchSettings(normalizeSettings({}), {
      companion: { ...DEFAULT_SETTINGS.companion, side: 'right', x: 1120, y: 420 }
    })
    expect(dragged.companion.x).toBe(1120)
    expect(dragged.companion.y).toBe(420)

    // Partial patch toggling side without x/y clears custom coordinates
    const toggledPartial = patchSettings(dragged, {
      companion: { side: 'left' } as Settings['companion']
    })
    expect(toggledPartial.companion.side).toBe('left')
    expect(toggledPartial.companion.x).toBeUndefined()
    expect(toggledPartial.companion.y).toBeUndefined()
    expect(
      companionBounds({ x: 0, y: 0, width: 1920, height: 1080 }, { width: 360, height: 520 }, {
        side: toggledPartial.companion.side,
        x: toggledPartial.companion.x,
        y: toggledPartial.companion.y
      }).x
    ).toBe(24)

    // Typed spread patch toggling side clears carried-over stale coordinates
    const toggledSpread = patchSettings(dragged, {
      companion: { ...dragged.companion, side: 'left' }
    })
    expect(toggledSpread.companion.side).toBe('left')
    expect(toggledSpread.companion.x).toBeUndefined()
    expect(toggledSpread.companion.y).toBeUndefined()

    // Explicit new coordinates passed alongside a side change are respected
    const explicitCoords = patchSettings(dragged, {
      companion: { ...dragged.companion, side: 'left', x: 180, y: 260 }
    })
    expect(explicitCoords.companion.side).toBe('left')
    expect(explicitCoords.companion.x).toBe(180)
    expect(explicitCoords.companion.y).toBe(260)

    // Updating another companion field on the same side preserves dragged coordinates
    const scaled = patchSettings(dragged, {
      companion: { ...dragged.companion, scale: 1.2 }
    })
    expect(scaled.companion.x).toBe(1120)
    expect(scaled.companion.y).toBe(420)
  })
})

describe('Library CRUD, gem progress, gear checklist, and undoRemove', () => {
  let tempDir: string

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'poe2g-lib-'))
  })

  afterEach(() => {
    rmSync(tempDir, { recursive: true, force: true })
  })

  it('keeps existing gem checks on preview guides after IDs resolve, including older compound keys', async () => {
    const { writeFileSync } = await import('node:fs')
    const checkedGems = {
      '1:preview10-gem-iQpOWb26':true,
      '0:2:preview10-gem-iQpOWb26:preview10-gem-rmyvDJ7l':true,
      '1:preview10-gem-Missing1':true
    }
    writeFileSync(join(tempDir, 'library.json'),JSON.stringify([{key:'planner:old',variant:1,checkedGems}]))
    const library = new Library(tempDir)
    const key = '1:Metadata/Items/Gems/SkillGemBladePlunge'
    expect(library.entry('planner:old')?.checkedGems).toEqual({
      [key]:true,
      '0:2:Metadata/Items/Gems/SkillGemBladePlunge:Metadata/Items/Gems/SupportGemImpalingBladeTwo':true,
      '1:preview10-gem-Missing1':true
    })
    library.toggleGemChecked('planner:old',key,false)
    library.flush()
    expect(new Library(tempDir).entry('planner:old')?.checkedGems[key]).toBeUndefined()
    library.toggleGemChecked('planner:old','1:preview10-gem-iQpOWb26',true)
    library.flush()
    expect(library.entry('planner:old')?.checkedGems[key]).toBe(true)
  })

  it('imports a single build without changing the recipient league or overwriting matching local progress', async () => {
    const library = new Library(tempDir)
    const doc = makeGuideDoc()
    const { writeFileSync } = await import('node:fs')
    const { dialog } = await import('electron')
    const file = join(tempDir, 'friend.poe2grimoire.json')
    const checkedGear = { '1:Boots:0123456789abcdef': true }
    writeFileSync(file, JSON.stringify({
      app: 'PoE2Grimoire', kind: 'friend-share', version: 1, doc,
      league: 'Other', progress: { variant: 1, notes: 'Shared plan', checkedGear }
    }))
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: false, filePaths: [file] })
    const app = Object.assign(Object.create(PoE2GrimoireApp.prototype), {
      library, codex: { win: {} }, gamedata: { get: () => ({}) },
      characterStore: { value: { ...DEFAULT_CHARACTER, league: '' }, update: vi.fn() },
      treeCache: new Map(), sheetCache: new Map(), openGuide: vi.fn(),
      pushState: vi.fn(), pushCompanionUpdate: vi.fn(), toast: vi.fn(), sheet: vi.fn()
    })
    expect((await app.importShareBundle()).ok).toBe(true)
    expect(library.entry(doc.key)?.checkedGear).toEqual(checkedGear)
    expect(app.characterStore.update).not.toHaveBeenCalled()
    library.patch(doc.key, { notes: 'My own local notes' })
    await app.importShareBundle()
    expect(library.entry(doc.key)?.notes).toBe('My own local notes')
    expect(library.list()).toHaveLength(1)
    library.flush()
  })

  it('previews private backups, keeps existing builds, restores only selected data and consumes the token once', async () => {
    const library = new Library(tempDir)
    const existing = makeGuideDoc()
    const added = makeGuideDoc({ key: 'guide:orb', title: 'Orb', url: 'https://maxroll.gg/poe2/build-guides/orb' })
    library.add(existing)
    const file = join(tempDir, 'private.json')
    const { writeFileSync } = await import('node:fs')
    const { dialog } = await import('electron')
    writeFileSync(file, JSON.stringify({
      app: 'PoE2Grimoire', version: 1,
      docs: [existing, added, { nativeCode: 'bad' }, { key: 'broken' }],
      library: [{ key: existing.key, notes: 'do not overwrite' }, { key: added.key, notes: 'restored' }],
      character: { ...DEFAULT_CHARACTER, level: 55, followingKey: added.key, followingVariant: 1 },
      pins: [{ id: 'note', kind: 'text', title: 'My pin', body: 'Progress' }],
      settings: { ...DEFAULT_SETTINGS, accent: 'vaal' },
      records: { 'journey:v1:unlinked': '["act1"]' }
    }))
    vi.mocked(dialog.showOpenDialog).mockResolvedValue({ canceled: false, filePaths: [file] })
    const store = <T,>(value: T) => ({ value, set(data: T) { this.value = data } })
    const app = Object.assign(Object.create(PoE2GrimoireApp.prototype), {
      library, codex: { win: {} }, gamedata: { get: () => ({}) },
      characterStore: store(DEFAULT_CHARACTER), pinsStore: store([]), settingsStore: store(DEFAULT_SETTINGS),
      pushCompanionUpdate: vi.fn(), pushState: vi.fn(), updateHud: vi.fn(), sheet: vi.fn(),
      configureInlays: vi.fn(), dismissBubble: vi.fn(), toast: vi.fn()
    })
    const { preview } = await app.importLibrary()
    expect(preview).toMatchObject({ titles: ['Orb'], skipped: 2, duplicates: 1, pins: 1, records: 1 })
    expect(library.has(added.key)).toBe(false)
    const choices = { builds: true, pins: true, appearance: false, character: false, records: true }
    expect(app.restoreLibrary('wrong', choices).ok).toBe(false)
    const result = app.restoreLibrary(preview.token, choices)
    expect(result.ok).toBe(true)
    expect(result.records['journey:v1:unlinked']).toBe('["act1"]')
    expect(library.entry(added.key)?.notes).toBe('restored')
    expect(library.entry(existing.key)?.notes).toBe('')
    expect(app.pinsStore.value).toHaveLength(1)
    expect(app.characterStore.value.level).toBe(DEFAULT_CHARACTER.level)
    expect(app.settingsStore.value).toEqual(DEFAULT_SETTINGS)
    expect(app.restoreLibrary(preview.token, choices).ok).toBe(false)
    const again = await app.importLibrary()
    expect(again.preview.duplicates).toBe(2)
    expect(again.preview.pins).toBe(0)
    const done = app.restoreLibrary(again.preview.token, { ...choices, builds: false, character: true })
    expect(done.ok).toBe(true)
    expect(app.characterStore.value).toMatchObject({ level: 55, followingKey: added.key, followingVariant: 1 })
    library.flush()
  })

  it('adds a guide, resolves visible variants, switches variant & skillStep, and persists checklists', () => {
    const lib = new Library(tempDir)
    const doc = makeGuideDoc()
    const entry = lib.add(doc)

    expect(entry.key).toBe('guide:spark-stormweaver')
    expect(entry.hasBuild).toBe(true)
    expect(entry.variants.map((v) => v.name)).toEqual(['Campaign', 'Endgame'])
    expect(entry.variant).toBe(1)

    lib.setVariant(entry.key, 0)
    expect(lib.entry(entry.key)?.variant).toBe(0)

    lib.setSkillStep(entry.key, 3)
    expect(lib.entry(entry.key)?.skillStep).toBe(3)

    lib.toggleGemChecked(entry.key, '0:0:SupportGemArcaneTempo', true)
    expect(lib.entry(entry.key)?.checkedGems['0:0:SupportGemArcaneTempo']).toBe(true)
    lib.toggleGemChecked(entry.key, '0:0:SupportGemArcaneTempo', false)
    expect(lib.entry(entry.key)?.checkedGems['0:0:SupportGemArcaneTempo']).toBeUndefined()

    lib.toggleGear(entry.key, 1, 'Weapon', true)
    expect(lib.entry(entry.key)?.checkedGear['1:Weapon']).toBe(true)
    lib.toggleGear(entry.key, 1, 'Weapon', false)
    expect(lib.entry(entry.key)?.checkedGear['1:Weapon']).toBeUndefined()

    lib.toggleQuest(entry.key, 'act2-venom-draught', true)
    expect(lib.entry(entry.key)?.checkedQuests?.['act2-venom-draught']).toBe(true)

    lib.flush()
    const reloaded = new Library(tempDir)
    expect(reloaded.entry(entry.key)?.skillStep).toBe(3)
    expect(reloaded.entry(entry.key)?.checkedQuests?.['act2-venom-draught']).toBe(true)
    expect(reloaded.doc(entry.key)?.title).toBe('Spark Stormweaver Guide')
  })

  it('removes and restores a guide at its original index (undoRemove)', () => {
    const lib = new Library(tempDir)
    lib.add(makeGuideDoc({ key: 'guide:first', slug: 'first', title: 'First Build' }))
    lib.add(makeGuideDoc({ key: 'guide:second', slug: 'second', title: 'Second Build' }))
    expect(lib.list().map((e) => e.key)).toEqual(['guide:second', 'guide:first'])

    const removed = lib.remove('guide:second')
    expect(removed).toBeDefined()
    expect(removed?.index).toBe(0)
    expect(lib.has('guide:second')).toBe(false)

    lib.restore(removed!)
    expect(lib.list().map((e) => e.key)).toEqual(['guide:second', 'guide:first'])
    expect(lib.doc('guide:second')?.title).toBe('Second Build')
  })

  it('preserves an existing planner profile in Library.add() when a refreshed doc lacks profile', () => {
    const lib = new Library(tempDir)
    const full = makeGuideDoc({ title: 'Spark Stormweaver Guide v1', capturedAt: 1_700_000_000_000 })
    const initial = lib.add(full)
    expect(initial.hasBuild).toBe(true)
    expect(initial.variants).toHaveLength(2)
    lib.flush()

    // Reload with cold in-memory doc cache to ensure disk-backed profile is also preserved
    const reloaded = new Library(tempDir)
    const { profile: _dropped, ...withoutProfile } = full
    const downgraded: GuideDoc = {
      ...withoutProfile,
      title: 'Spark Stormweaver Guide v2',
      capturedAt: 1_700_000_050_000,
      source: 'import'
    }

    const updated = reloaded.add(downgraded)
    expect(updated.hasBuild).toBe(true)
    expect(updated.title).toBe('Spark Stormweaver Guide v2')
    expect(updated.variants.map((v) => v.name)).toEqual(['Campaign', 'Endgame'])
    expect(reloaded.doc(full.key)?.profile?.id).toBe('abc123')
    expect(reloaded.doc(full.key)?.plannerId).toBe('abc123')
    reloaded.flush()

    const verified = new Library(tempDir)
    expect(verified.entry(full.key)?.hasBuild).toBe(true)
    expect(verified.doc(full.key)?.profile?.id).toBe('abc123')
  })

  it('sanitizes untrusted/partial backup GuideDocs and guards malformed tags without crashing', () => {
    const partial = sanitizeImportedDoc({
      key: 'guide:edited-backup',
      url: 'https://maxroll.gg/poe2/build-guides/edited-backup',
      title: 'Edited Backup Build',
      tags: ['Endgame', 123, null],
      toc: [{ id: 'gear', title: 'Gear' }, { id: 99, title: 'Bad' }, null],
      capturedAt: Number.NaN
    })
    expect(partial).not.toBeNull()
    expect(partial!.tags).toEqual(['Endgame'])
    expect(partial!.toc).toEqual([{ id: 'gear', title: 'Gear' }])
    expect(Number.isFinite(partial!.capturedAt)).toBe(true)

    // Missing tags/toc still sanitize cleanly
    const bare = sanitizeImportedDoc({
      key: 'planner:xyz987',
      url: 'https://maxroll.gg/poe2/planner/xyz987',
      title: 'Bare Planner'
    })
    expect(bare).not.toBeNull()
    expect(bare!.tags).toEqual([])
    expect(bare!.toc).toEqual([])

    // Invalid URLs or non-PoE2 URLs are rejected
    expect(
      sanitizeImportedDoc({
        key: 'guide:evil',
        url: 'javascript:alert(1)',
        title: 'Evil'
      })
    ).toBeNull()
    expect(
      sanitizeImportedDoc({
        key: 'guide:other',
        url: 'https://maxroll.gg/poe2/tierlists/leveling',
        title: 'Not a Build'
      })
    ).toBeNull()
    expect(
      sanitizeImportedDoc({
        key: 'guide:d4',
        url: 'https://maxroll.gg/d4/build-guides/barbarian',
        title: 'Wrong Game'
      })
    ).toBeNull()

    // Library.add defensively handles a GuideDoc whose tags are missing or malformed
    const lib = new Library(tempDir)
    const malformedDoc = {
      ...makeGuideDoc({ key: 'guide:malformed-tags', slug: 'malformed-tags' }),
      tags: undefined as unknown as string[]
    }
    const entry = lib.add(malformedDoc)
    expect(entry.tags).toEqual([])
    expect(() => entry.tags.join(' ')).not.toThrow()
  })
})

describe('isAllowedPoe2Url & matchGameDataKind', () => {
  it('allows only HTTPS Maxroll/Discord auth URLs and blocks off-site or insecure schemes', () => {
    expect(isAllowedPoe2Url('https://maxroll.gg/poe2/build-guides/spark-stormweaver')).toBe(true)
    expect(isAllowedPoe2Url('https://www.maxroll.gg/poe2/planner/abc123')).toBe(true)
    expect(isAllowedPoe2Url('https://planners.maxroll.gg/profiles/poe2/abc123')).toBe(true)
    expect(isAllowedPoe2Url('https://assets-ng.maxroll.gg/poe2planner/game/data.min.json')).toBe(true)
    expect(isAllowedPoe2Url('http://maxroll.gg/poe2/build-guides/spark')).toBe(false)
    expect(isAllowedPoe2Url('https://evil.example/poe2/build-guides/spark')).toBe(false)
    expect(isAllowedPoe2Url('https://maxroll.gg.evil.example/poe2')).toBe(false)
    expect(isAllowedPoe2Url('javascript:alert(1)')).toBe(false)
    expect(isAllowedPoe2Url('file:///C:/Windows/System32')).toBe(false)
  })

  it('matches all 6 Maxroll PoE 2 game JSON filenames and ignores non-PoE2 or unrelated JSONs', () => {
    expect(matchGameDataKind('https://assets-ng.maxroll.gg/poe2planner/game/data.min.json')).toBe('data')
    // Preview planners fetch the pre-Duelist tree. Never save it over the released tree.
    expect(matchGameDataKind('https://assets-ng.maxroll.gg/poe2planner/game/tree404.json?aeeef759')).toBeNull()
    expect(matchGameDataKind('https://assets-ng.maxroll.gg/poe2planner/game/tree405.json')).toBe('tree')
    expect(matchGameDataKind('https://assets-ng.maxroll.gg/poe2planner/game/tree512.json?v=3')).toBe('tree')
    expect(matchGameDataKind('https://assets-ng.maxroll.gg/poe2planner/game/endgame.json')).toBe('endgame')
    expect(matchGameDataKind('https://assets-ng.maxroll.gg/poe2planner/game/endgame405.json')).toBe('endgame')
    expect(matchGameDataKind('https://assets-ng.maxroll.gg/poe2planner/game/gemAcquisition.min.json')).toBe(
      'gemAcquisition'
    )
    expect(matchGameDataKind('https://assets-ng.maxroll.gg/poe2planner/game/trade_stats.json')).toBe('tradeStats')
    expect(matchGameDataKind('https://assets-ng.maxroll.gg/poe2planner/game/uniques.json')).toBe('uniques')

    expect(matchGameDataKind('https://assets-ng.maxroll.gg/poe2planner/game/unknown.json')).toBeNull()
    expect(matchGameDataKind('https://assets-ng.maxroll.gg/d4-tools/game/data.min.json')).toBeNull()
  })

  it('blocks ad-tech hosts while allowing Maxroll main frames and game data', () => {
    expect(shouldBlock('https://securepubads.g.doubleclick.net/tag/js/gpt.js', 'script')).toBe(true)
    expect(shouldBlock('https://maxroll.gg/poe2/build-guides/spark', 'mainFrame')).toBe(false)
    expect(shouldBlock('https://assets-ng.maxroll.gg/poe2planner/game/data.min.json', 'xhr')).toBe(false)
  })
})

describe('HotkeyManager EE2 deconfliction', () => {
  it('never registers any hotkey that conflicts with Exiled Exchange 2 and reports conflict cleanly', () => {
    const registered = new Set<string>()
    const gs: GlobalShortcutLike = {
      register: vi.fn((acc: string) => {
        registered.add(acc)
        return true
      }),
      unregister: vi.fn((acc: string) => {
        registered.delete(acc)
      })
    }
    const mgr = new HotkeyManager(gs, {
      workspace: vi.fn(),
      toggleCodex: vi.fn(),
      toggleHud: vi.fn(),
      openSearch: vi.fn(),
      togglePeek: vi.fn()
    })
    const ee2: Ee2ConfigSummary = {
      configPath: 'C:/fake/config.json',
      overlayKey: 'Shift+Space',
      priceCheckHotkeys: ['Ctrl+D', 'Alt+D'],
      hotkeys: ['Shift+Space', 'Ctrl+D', 'Alt+D', 'F6'],
      restoreClipboard: false,
      mapStats: [],
      loadedAt: 1000
    }

    const res = mgr.apply(DEFAULT_SETTINGS.hotkeys, true, ee2)
    expect(registered.has('F6')).toBe(false)
    expect(registered.has('F7')).toBe(true)
    expect(registered.has('Shift+F6')).toBe(true)
    expect(registered.has('Ctrl+F7')).toBe(true)
    expect(res.conflicts).toHaveLength(1)
    expect(res.conflicts[0].grimoireAction).toBe('toggleCodex')
    expect(res.conflicts[0].hotkey).toBe('F6')
    expect(res.errors.some((e) => e.includes('F6') && e.includes('Exiled Exchange 2'))).toBe(true)

    // Deactivating releases all registered keys
    mgr.apply(DEFAULT_SETTINGS.hotkeys, false, ee2)
    expect(registered.size).toBe(0)
  })

  it('refuses to register EE2 reserved default hotkeys (Ctrl+D, Alt+D, Shift+Space, F5, F9) even when ee2Config is null', () => {
    const reserved = ['Ctrl+D', 'Alt+D', 'Shift+Space', 'F5', 'F9'] as const

    for (const key of reserved) {
      const registered = new Set<string>()
      const gs: GlobalShortcutLike = {
        register: vi.fn((acc: string) => {
          registered.add(acc)
          return true
        }),
        unregister: vi.fn((acc: string) => {
          registered.delete(acc)
        })
      }
      const mgr = new HotkeyManager(gs, {
        workspace: vi.fn(),
        toggleCodex: vi.fn(),
        toggleHud: vi.fn(),
        openSearch: vi.fn(),
        togglePeek: vi.fn()
      })

      const res = mgr.apply({ ...DEFAULT_SETTINGS.hotkeys, toggleCodex: key }, true, null)
      expect(registered.has(key)).toBe(false)
      expect(gs.register).not.toHaveBeenCalledWith(key, expect.any(Function))
      expect(res.conflicts).toEqual([
        expect.objectContaining({
          grimoireAction: 'toggleCodex',
          hotkey: key
        })
      ])
      expect(res.errors.some((e) => e.includes(key) && e.includes('Exiled Exchange 2'))).toBe(true)
    }

    // Also catches case/alias variants and merges with custom EE2 config without duplicating entries
    const partialEe2: Ee2ConfigSummary = {
      configPath: 'C:/fake/config.json',
      priceCheckHotkeys: ['Ctrl+D'],
      hotkeys: ['Ctrl+D', 'F8'],
      restoreClipboard: false,
      mapStats: [],
      loadedAt: 2000
    }
    const merged = findAllEe2Conflicts(
      {
        toggleCodex: 'control+d',
        toggleHud: 'f8',
        openSearch: 'shift+spacebar',
        togglePeek: 'f5'
      },
      partialEe2
    )
    expect(merged).toHaveLength(4)
    expect(merged.map((c) => `${c.grimoireAction}:${c.hotkey}`)).toEqual([
      'toggleCodex:Ctrl+D',
      'toggleHud:F8',
      'openSearch:Shift+Space',
      'togglePeek:F5'
    ])
  })
})

describe('GameWatcher & EE2 clipboard-target handoff', () => {
  it('recognizes all PoE 2 executables and Exiled Exchange 2 executables', () => {
    expect(isGameImage('C:\\Steam\\steamapps\\common\\Path of Exile 2\\PathOfExileSteam.exe')).toBe(true)
    expect(isGameImage('C:\\Program Files\\Grinding Gear Games\\PathOfExile.exe')).toBe(true)
    expect(isGameImage('C:\\Games\\PoE2\\PathOfExile_x64.exe')).toBe(true)
    expect(isGameImage('C:\\Windows\\notepad.exe')).toBe(false)

    expect(isEe2Image('C:\\Users\\player\\AppData\\Local\\Programs\\Exiled Exchange 2\\Exiled Exchange 2.exe')).toBe(
      true
    )
    expect(isEe2Image('C:\\Tools\\exiled-exchange-2.exe')).toBe(true)
    expect(isEe2Image('C:\\Windows\\explorer.exe')).toBe(false)
  })

  it('keeps isClipboardTargetActive true during PoE 2 and EE2 foreground handoffs', () => {
    let fgHwnd = 100n
    const pidMap = new Map<bigint, number>([
      [100n, 1001],
      [200n, 2002],
      [300n, 3003]
    ])
    const imgMap = new Map<number, string>([
      [1001, 'C:\\Games\\PathOfExileSteam.exe'],
      [2002, 'C:\\Apps\\Exiled Exchange 2.exe'],
      [3003, 'C:\\Windows\\notepad.exe']
    ])

    const fakeWin32: Win32 = {
      foregroundWindow: () => fgHwnd,
      windowPid: (h) => pidMap.get(h) ?? 0,
      findGameWindow: () => 100n,
      processImage: (pid) => imgMap.get(pid) ?? null,
      windowRect: () => ({ x: 0, y: 0, width: 2560, height: 1440 }),
      setForeground: () => true,
      isIconic: () => false,
      keyDown: () => false,
      clipboardSequenceNumber: () => 1,
      readClipboardText: () => ''
    }

    const watcher = new GameWatcher(fakeWin32, { ownPid: 9999 })
    watcher.poll()
    expect(watcher.status().running).toBe(true)
    expect(watcher.status().foreground).toBe(true)
    expect(watcher.isClipboardTargetActive()).toBe(true)

    // Focus hands off to Exiled Exchange 2 on Ctrl+D
    fgHwnd = 200n
    watcher.poll()
    expect(watcher.status().foreground).toBe(false)
    expect(watcher.status().ee2Foreground).toBe(true)
    expect(watcher.isClipboardTargetActive()).toBe(true)

    // Focus moves to Notepad
    fgHwnd = 300n
    watcher.poll()
    expect(watcher.status().ee2Foreground).toBe(false)
    expect(watcher.isClipboardTargetActive()).toBe(false)
  })
})

describe('recomputeCharacterFromEquipped', () => {
  it('keeps manually entered Spirit totals including zero across local gear comparisons', () => {
    for (const total of [0, 30, 60, 121]) {
      const spirit = { total, reserved: 30, manual: true }
      const char = { ...DEFAULT_CHARACTER, spirit }
      expect(recomputeCharacterFromEquipped(char).spirit).toEqual(spirit)
    }
  })

  it('sums resistances, attributes, and campaign base Spirit + gear Spirit across equipped items', () => {
    const ring: ParsedEquipment = {
      kind: 'equipment',
      raw: '',
      itemClass: 'Rings',
      rarity: 'rare',
      name: 'Tempest Coil',
      baseType: 'Prismatic Ring',
      slotCandidates: ['Ring', 'Ring2'],
      sockets: 0,
      runes: [],
      enchants: [],
      requirements: {},
      implicits: [],
      explicits: [],
      fractured: [],
      desecrated: [],
      corrupted: false,
      resistances: { fire: 35, cold: 20, lightning: 15 },
      attributes: { int: 28, str: 10 }
    }
    const amulet: ParsedEquipment = {
      kind: 'equipment',
      raw: '',
      itemClass: 'Amulets',
      rarity: 'rare',
      name: 'Solar Pendant',
      baseType: 'Solar Amulet',
      slotCandidates: ['Amulet'],
      sockets: 0,
      runes: [],
      enchants: [],
      requirements: {},
      implicits: [],
      explicits: [],
      fractured: [],
      desecrated: [],
      corrupted: false,
      resistances: { fire: 10, chaos: 17 },
      attributes: { dex: 18, int: 12 },
      spirit: 45
    }

    const updated = recomputeCharacterFromEquipped({
      ...DEFAULT_CHARACTER,
      spirit: { total: 100, reserved: 60 },
      equipped: { Ring: ring, Amulet: amulet }
    })

    expect(updated.resistances).toEqual({ fire: 45, cold: 20, lightning: 15, chaos: 17 })
    expect(updated.attributes).toEqual({ str: 10, dex: 18, int: 40 })
    expect(updated.spirit).toEqual({ total: 145, reserved: 60 })
    expect(updated.updatedAt).toBeTypeOf('number')
  })

  it('skips Weapon2 and Offhand2 so Weapon Set I and Weapon Set II are never double-counted', () => {
    const makeWeapon = (name: string, fire: number, int: number, spirit: number): ParsedEquipment => ({
      kind: 'equipment',
      raw: '',
      itemClass: 'Sceptres',
      rarity: 'rare',
      name,
      baseType: 'Rattling Sceptre',
      slotCandidates: ['Weapon', 'Offhand', 'Weapon2', 'Offhand2'],
      sockets: 0,
      runes: [],
      enchants: [],
      requirements: {},
      implicits: [],
      explicits: [],
      fractured: [],
      desecrated: [],
      corrupted: false,
      resistances: { fire },
      attributes: { int },
      spirit
    })

    const updated = recomputeCharacterFromEquipped({
      ...DEFAULT_CHARACTER,
      equipped: {
        Weapon: makeWeapon('Set I Main', 20, 15, 30),
        Offhand: makeWeapon('Set I Off', 15, 10, 40),
        Weapon2: makeWeapon('Set II Main', 45, 50, 100),
        Offhand2: makeWeapon('Set II Off', 40, 40, 100)
      }
    })

    expect(updated.resistances.fire).toBe(35)
    expect(updated.attributes.int).toBe(25)
    expect(updated.spirit.total).toBe(170)
  })
})

describe('reconcileFollowing', () => {
  const makeEntry = (key: string, hasBuild: boolean, variant = 0): LibraryEntry => ({
    key,
    title: key,
    tags: [],
    url: `https://maxroll.gg/poe2/build-guides/${key}`,
    hasBuild,
    variants: hasBuild ? [{ index: variant, name: 'Endgame' }] : [],
    variant,
    checkedGear: {},
    checkedGems: {},
    notes: '',
    addedAt: 1000,
    capturedAt: 1000
  })

  function mountFollow() {
    const a = makeEntry('guide:a', true, 1)
    const b = makeEntry('guide:b', true, 2)
    const entries = [a, b]
    const handlers: Record<string, (...args: unknown[]) => void> = {}
    const store = <T,>(value: T) => ({
      value,
      update(fn: (current: T) => T) { this.value = fn(this.value) }
    })
    const characterStore = store({ ...DEFAULT_CHARACTER, followingKey: a.key, followingVariant: 1 })
    const uiStore = store({ activeKey: a.key })
    const app = Object.assign(Object.create(PoE2GrimoireApp.prototype), {
      handle: (name: string, fn: typeof handlers[string]) => { handlers[name] = fn },
      library: {
        list: () => entries,
        entry: (key: string) => entries.find(e => e.key === key),
        doc: (key: string) => ({ key, plannerId: 'new-planner' }),
        remove: () => ({ entry: entries.shift() }),
        restore: () => entries.unshift(a)
      },
      uiStore, characterStore, pinsStore: store([]),
      toast: vi.fn(), updateHud: vi.fn(), pushCompanionUpdate: vi.fn(),
      pushState: vi.fn(), openVariant: () => 2,
      sheet: (key: string) => key === b.key || a.hasBuild ? { key } : null
    })
    app.registerIpc()
    return { app, handlers, characterStore, uiStore, a, b }
  }

  it('suspends live advice while the followed planner is refreshing, then resumes it', () => {
    const { app, characterStore, uiStore, a, b } = mountFollow()
    uiStore.value.activeKey = b.key
    a.hasBuild = false
    app.settleFollowing()
    expect(characterStore.value.followingKey).toBe(a.key)
    expect(app.currentBuildContext()).toBeNull()
    a.hasBuild = true
    app.settleFollowing()
    expect(app.currentBuildContext()?.entry.key).toBe(a.key)
  })

  it('undo restores the removed follow, variant and open page', () => {
    const { handlers, characterStore, uiStore, a, b } = mountFollow()
    handlers['library:remove'](a.key)
    expect(characterStore.value.followingKey).toBe(b.key)
    handlers['library:undoRemove']()
    expect(characterStore.value).toMatchObject({ followingKey: a.key, followingVariant: 1 })
    expect(uiStore.value.activeKey).toBe(a.key)
  })

  it('undo respects an explicit follow even when it is the same as the automatic fallback', () => {
    const { handlers, characterStore, a, b } = mountFollow()
    handlers['library:remove'](a.key)
    handlers['library:follow'](b.key, 2)
    handlers['library:undoRemove']()
    expect(characterStore.value.followingKey).toBe(b.key)
  })

  it('re-follows active or first build-bearing entry when the followed build is removed, and clears when none remain', () => {
    const buildA = makeEntry('guide:a', true, 1)
    const buildB = makeEntry('guide:b', true, 2)
    const guideOnly = makeEntry('guide:text-only', false, 0)

    // Still valid -> unchanged
    expect(
      reconcileFollowing(
        { ...DEFAULT_CHARACTER, followingKey: 'guide:a', followingVariant: 1 },
        [buildA, buildB],
        'guide:b'
      )
    ).toEqual({ changed: false, followingKey: 'guide:a', followingVariant: 1 })

    // Removed followed build -> re-follows active build-bearing entry (or first build-bearing entry if active lacks build)
    expect(
      reconcileFollowing(
        { ...DEFAULT_CHARACTER, followingKey: 'guide:removed', followingVariant: 1 },
        [guideOnly, buildB],
        'guide:text-only'
      )
    ).toEqual({ changed: true, followingKey: 'guide:b', followingVariant: 2 })

    // Removed last build-bearing entry -> clears stale followingKey & followingVariant
    expect(
      reconcileFollowing(
        { ...DEFAULT_CHARACTER, followingKey: 'guide:removed', followingVariant: 1 },
        [guideOnly],
        undefined
      )
    ).toEqual({ changed: true })
  })
})

describe('normalizeMaxrollUrlInput', () => {
  it('prepends https:// for scheme-less maxroll.gg/poe2 URLs while keeping invalid URLs rejected', () => {
    const bare = normalizeMaxrollUrlInput('maxroll.gg/poe2/build-guides/spark-stormweaver')
    expect(bare).toBe('https://maxroll.gg/poe2/build-guides/spark-stormweaver')
    expect(parseMaxrollPoe2Url(bare)).toEqual({ kind: 'guide', slug: 'spark-stormweaver' })

    const withWww = normalizeMaxrollUrlInput('  www.maxroll.gg/poe2/planner/ir20u90w#2  ')
    expect(withWww).toBe('https://www.maxroll.gg/poe2/planner/ir20u90w#2')
    expect(parseMaxrollPoe2Url(withWww)).toEqual({ kind: 'planner', id: 'ir20u90w', variant: 1 })

    expect(normalizeMaxrollUrlInput('https://maxroll.gg/poe2/planner/ir20u90w')).toBe(
      'https://maxroll.gg/poe2/planner/ir20u90w'
    )
    expect(parseMaxrollPoe2Url(normalizeMaxrollUrlInput('example.com/poe2/planner/abc'))).toBeNull()
    expect(parseMaxrollPoe2Url(normalizeMaxrollUrlInput('ftp://maxroll.gg/poe2/planner/abc'))).toBeNull()
  })
})

describe('isOwnRendererUrl', () => {
  it('accepts bundled renderer HTML files and rejects sibling renderer-* directories', () => {
    const prevDev = process.env.ELECTRON_RENDERER_URL
    delete process.env.ELECTRON_RENDERER_URL
    try {
      const own = pathToFileURL(resolve(mainDir, '../renderer/codex.html')).href
      const ownWithQuery = `${own}?view=1#top`
      const siblingEvil = pathToFileURL(resolve(mainDir, '../renderer-evil/codex.html')).href
      const traversal = `${pathToFileURL(resolve(mainDir, '../renderer')).href}/../renderer-evil/codex.html`

      expect(isOwnRendererUrl(own)).toBe(true)
      expect(isOwnRendererUrl(ownWithQuery)).toBe(true)
      expect(isOwnRendererUrl(siblingEvil)).toBe(false)
      expect(isOwnRendererUrl(traversal)).toBe(false)
    } finally {
      if (prevDev !== undefined) process.env.ELECTRON_RENDERER_URL = prevDev
    }
  })
})

describe('Dev CSP plugin & packaging icon resources', () => {
  it('keeps strict CSP in all 4 source HTML files and relaxes script-src/connect-src only in serve mode', () => {
    const plugin = devCspPlugin()
    expect(plugin.apply).toBe('serve')

    const repoRoot = resolve(mainDir, '../..')
    for (const page of ['codex.html', 'hud.html', 'companion.html', 'bubble.html']) {
      const html = readFileSync(join(repoRoot, 'src/renderer', page), 'utf8')
      expect(html).toContain("script-src 'self';")
      expect(html).not.toMatch(/script-src[^;]*'unsafe-inline'/)
      expect(html).toContain("connect-src 'self';")
      expect(html).not.toMatch(/connect-src[^;]*(?:ws:|http:)/)

      const devHtml = relaxDevCsp(html)
      expect(devHtml).toContain("script-src 'self' 'unsafe-inline';")
      expect(devHtml).toContain("connect-src 'self' ws: http:;")
    }
  })

  it('ships valid 256x256 icon.png, 32x32 tray.png, and multi-resolution icon.ico', () => {
    const repoRoot = resolve(mainDir, '../..')
    const pngSig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])

    const iconPng = readFileSync(join(repoRoot, 'resources/icon.png'))
    expect(iconPng.subarray(0, 8).equals(pngSig)).toBe(true)
    expect(iconPng.readUInt32BE(16)).toBe(256)
    expect(iconPng.readUInt32BE(20)).toBe(256)

    const trayPng = readFileSync(join(repoRoot, 'resources/tray.png'))
    expect(trayPng.subarray(0, 8).equals(pngSig)).toBe(true)
    expect(trayPng.readUInt32BE(16)).toBe(32)
    expect(trayPng.readUInt32BE(20)).toBe(32)

    const ico = readFileSync(join(repoRoot, 'resources/icon.ico'))
    expect(ico.readUInt16LE(0)).toBe(0) // reserved
    expect(ico.readUInt16LE(2)).toBe(1) // ICO type
    const count = ico.readUInt16LE(4)
    expect(count).toBe(5)
    const sizes: number[] = []
    for (let i = 0; i < count; i++) {
      const off = 6 + i * 16
      const w = ico[off] === 0 ? 256 : ico[off]
      const h = ico[off + 1] === 0 ? 256 : ico[off + 1]
      const byteSize = ico.readUInt32LE(off + 8)
      const imgOffset = ico.readUInt32LE(off + 12)
      expect(w).toBe(h)
      expect(byteSize).toBeGreaterThan(0)
      expect(imgOffset + byteSize).toBeLessThanOrEqual(ico.length)
      sizes.push(w)
      if (w === 256) {
        expect(ico.subarray(imgOffset, imgOffset + 8).equals(pngSig)).toBe(true)
      }
    }
    expect(sizes).toEqual([16, 32, 48, 64, 256])
  })
})

describe('computePassiveCompanionSteps', () => {
  const playableIds = Array.from({ length: 12 }, (_, idx) => idx + 1)
  const tree: PassiveTreeViewModel = {
    nodes: [
      { id: 1000, name: 'Sorceress', kind: 'classStart', x: 0, y: 0, taken: true, stats: [] },
      ...playableIds.map((id, idx) => ({
        id,
        name: idx === 5 ? 'Arcane Surge' : idx === 10 ? 'Eldritch Battery' : `Small ${id}`,
        kind: (idx === 5 ? 'notable' : idx === 10 ? 'keystone' : 'small') as PassiveTreeViewModel['nodes'][number]['kind'],
        x: idx * 10,
        y: 0,
        taken: true,
        order: id,
        stats: [`+10% stat ${id}`]
      }))
    ],
    edges: [],
    bounds: { minX: 0, maxX: 120, minY: 0, maxY: 10 },
    steps: [],
    activeStepIndex: 0,
    allocatedIds: [1000, ...playableIds],
    allocationOrder: [1000, ...playableIds],
    weaponSet1Ids: [],
    weaponSet2Ids: [],
    totalPoints: 12,
    ascendancyPoints: 0,
    attributeTotals: { str: 0, dex: 0, int: 60 }
  }

  it('uses shared point costs for split sets and ascendancy steps when a timeline is available',()=>{
    const split={...tree,nodes:tree.nodes.map(n=>({...n,stepIndex:n.id-1})),
      steps:[1,1,1,2,3].map((cumulativePoints,index)=>({index,name:'Step',cumulativePoints,keyNodes:[],addedCount:1,removedCount:0}))}
    expect(computePassiveCompanionSteps(split,2).passiveNextSteps[0].id).toBe(4)
    expect(computePassiveCompanionSteps(split,1).passiveNextSteps[0].id).toBe(1)
  })
  it('starts at Step 1 for level 1 and tracks next notable and keystone', () => {
    const res = computePassiveCompanionSteps(tree, 1)
    expect(res.offset).toBe(0)
    expect(res.passiveNextSteps).toHaveLength(10)
    expect(res.passiveNextSteps[0].id).toBe(1)
    expect(res.passiveNextSteps[9].id).toBe(10)
    expect(res.nextNotable).toEqual({
      id: 6,
      name: 'Arcane Surge',
      stepsAway: 6,
      stats: ['+10% stat 6']
    })
    expect(res.nextKeystone).toEqual({
      id: 11,
      name: 'Eldritch Battery',
      stepsAway: 11,
      stats: ['+10% stat 11']
    })
  })

  it('advances smoothly mid-tree without skipping or repeating steps', () => {
    const res = computePassiveCompanionSteps(tree, 5)
    expect(res.offset).toBe(4)
    expect(res.passiveNextSteps.map((n) => n.id)).toEqual([5, 6, 7, 8, 9, 10, 11, 12])
    expect(res.nextNotable?.stepsAway).toBe(2)
    expect(res.nextKeystone?.stepsAway).toBe(7)
  })

  it('clamps at the end of the tree instead of wrapping back to Step 1 once level exceeds passive count', () => {
    const exact = computePassiveCompanionSteps(tree, 13)
    expect(exact.offset).toBe(12)
    expect(exact.passiveNextSteps).toEqual([])
    expect(exact.nextNotable).toBeUndefined()
    expect(exact.nextKeystone).toBeUndefined()

    const beyond = computePassiveCompanionSteps(tree, 95)
    expect(beyond.offset).toBe(12)
    expect(beyond.passiveNextSteps).toEqual([])
    expect(beyond.nextNotable).toBeUndefined()
    expect(beyond.nextKeystone).toBeUndefined()
  })
})

describe('applyHudIgnoreMouseEvents', () => {
  it('passes { forward: false } when ignoring and omits the 2nd arg (never explicit undefined) when interactive', () => {
    const setIgnoreMouseEvents = vi.fn()
    const fakeWin = { setIgnoreMouseEvents }

    applyHudIgnoreMouseEvents(fakeWin, true)
    expect(setIgnoreMouseEvents).toHaveBeenNthCalledWith(1, true, { forward: false })
    expect(setIgnoreMouseEvents.mock.calls[0]).toHaveLength(2)

    applyHudIgnoreMouseEvents(fakeWin, false)
    expect(setIgnoreMouseEvents).toHaveBeenNthCalledWith(2, false)
    expect(setIgnoreMouseEvents.mock.calls[1]).toHaveLength(1)
  })
})

describe('session loot on the desktop bridge', () => {
  it('isolates additions, deletes and resets by the active character and league', () => {
    const actions: Record<string, (...args: unknown[]) => any> = {}
    const character = { ...DEFAULT_CHARACTER, name: 'Player One' }
    const inventory = {
      value: [] as unknown[],
      set(next: unknown[]) { this.value = next },
      update(fn: (v: unknown[]) => unknown[]) { return this.value = fn(this.value) }
    }
    let league = 'Standard'
    const app = Object.assign(Object.create(PoE2GrimoireApp.prototype), {
      handle: (name: string, fn: typeof actions[string]) => { actions[name] = fn },
      sessionLootStore: inventory,
      characterStore: { value: character }, itemLeague: () => league,
      journey: { snapshot: () => ({ status: 'watching', zone: 'Old zone' }), reset: vi.fn() },
      pushState: vi.fn()
    })
    app.registerIpc()
    const record = actions['journey:logDrop']
    const [first] = record('Divine Orb', 2, 10)
    expect(first).toMatchObject({ character: 'Player One', league, count: 2, unitPriceEx: 10 })
    expect(first.zone).toBeUndefined()
    expect(() => record('Divine Orb', 1.5)).toThrow()
    character.name = 'Other'
    expect(record('Exalted Orb', 3)).toHaveLength(1)
    expect(actions['journey:removeDrop'](first.id)).toHaveLength(1)
    league = 'Challenge'
    expect(record('Chaos Orb', 1)).toHaveLength(1)
    actions['journey:reset']()
    expect(inventory.value).toHaveLength(2)
    league = 'Standard'
    actions['journey:clearDrops']()
    expect(inventory.value).toEqual([first])
  })
})

it('only links to a configured GitHub repository for manual release downloads', () => {
  expect(releasesPage('KatoGrey/PoE2Grimoire')).toBe('https://github.com/KatoGrey/PoE2Grimoire/releases')
  expect(releasesPage()).toBe('')
  expect(releasesPage('https://example.com/test')).toBe('')
  expect(releasesPage('owner/project?x=1')).toBe('')
})
