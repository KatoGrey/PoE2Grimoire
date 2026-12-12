import { describe, expect, it } from 'vitest'
import type { GuideDoc, LibraryEntry } from '@shared/types'
import {
  MAX_SHARE_BUNDLE_BYTES,
  createFriendShareBundle,
  parseFriendShareBundle,
  shareBundleSlug
} from '@shared/share-bundle'

function makeGuideDoc(overrides?: Partial<GuideDoc>): GuideDoc {
  return {
    key: 'guide:spark-stormweaver',
    url: 'https://maxroll.gg/poe2/build-guides/spark-stormweaver',
    slug: 'spark-stormweaver',
    title: 'Spark Stormweaver',
    className: 'Sorceress',
    ascendancy: 'Stormweaver',
    heroImage: 'https://assets-ng.maxroll.gg/images/poe2/ascendancy-bkg/stormweaver.webp',
    author: 'Tester',
    patch: '0.2.0',
    tags: ['Endgame', 'Lightning'],
    toc: [{ id: 'gear', title: 'Gear' }],
    plannerId: 'abc123',
    defaultVariant: 0,
    capturedAt: 1_750_000_000_000,
    source: 'page',
    profile: {
      id: 'abc123',
      name: 'Spark Stormweaver',
      class: 'Sorceress',
      ascendancy: 'Stormweaver',
      data: {
        profiles: [{ name: 'Endgame', level: 92 }],
        items: {}
      }
    },
    ...overrides
  }
}

function makeEntry(overrides?: Partial<LibraryEntry>): LibraryEntry {
  return {
    key: 'guide:spark-stormweaver',
    title: 'Spark Stormweaver',
    customName: 'My Spark Buddy Build',
    className: 'Sorceress',
    ascendancy: 'Stormweaver',
    tags: ['Endgame'],
    url: 'https://maxroll.gg/poe2/build-guides/spark-stormweaver',
    hasBuild: true,
    variants: [
      { index: 0, name: 'Leveling', level: 40 },
      { index: 1, name: 'Endgame', level: 92 }
    ],
    variant: 1,
    skillStep: 2,
    skillStepsByVariant: { 0: 1, 1: 2 },
    passiveBonus: 4,
    passiveMarkers: { 1: { id: 102, visit: 1 } },
    ascendancyMarkers: { 1: 602 },
    checkedGear: { '1:Weapon': true, '1:Amulet': true },
    checkedGems: { '2:0:spark': true },
    checkedQuests: { beira: true, king: true },
    notes: 'Swap to Archmage once mana hits 2500.',
    addedAt: 1_750_000_000_000,
    capturedAt: 1_750_000_000_000,
    ...overrides
  }
}

describe('Friend Share Bundle (.poe2grimoire)', () => {
  it('round-trips a Maxroll build preserving notes, markers, progress, league, and theme', () => {
    const doc = makeGuideDoc()
    const entry = makeEntry()

    const bundle = createFriendShareBundle({
      doc,
      entry,
      accent: 'storm',
      league: 'Dawn of the Hunt',
      appVersion: '0.6.0'
    })

    const raw = JSON.stringify(bundle)
    const parsed = parseFriendShareBundle(raw)

    expect(parsed.app).toBe('PoE2Grimoire')
    expect(parsed.kind).toBe('friend-share')
    expect(parsed.version).toBe(1)
    expect(parsed.accent).toBe('storm')
    expect(parsed.league).toBe('Dawn of the Hunt')
    expect(parsed.doc.key).toBe('guide:spark-stormweaver')
    expect(parsed.doc.title).toBe('Spark Stormweaver')
    expect(parsed.progress).toEqual({
      customName: 'My Spark Buddy Build',
      notes: 'Swap to Archmage once mana hits 2500.',
      variant: 1,
      skillStep: 2,
      skillStepsByVariant: { 0: 1, 1: 2 },
      passiveBonus: 4,
      passiveMarkers: { 1: { id: 102, visit: 1 } },
      ascendancyMarkers: { 1: 602 },
      checkedGear: { '1:Weapon': true, '1:Amulet': true },
      checkedGems: { '2:0:spark': true },
      checkedQuests: { beira: true, king: true }
    })
  })

  it('round-trips PoB2 and native .build docs with empty URLs', () => {
    const pobDoc = makeGuideDoc({
      key: 'pob2:deadbeef0123456789abcdef',
      url: '',
      source: 'import',
      tags: ['PoB2', 'Sorceress'],
      plannerId: undefined,
      slug: undefined
    })
    const pobEntry = makeEntry({ key: pobDoc.key, url: '' })
    const bundle = createFriendShareBundle({ doc: pobDoc, entry: pobEntry, appVersion: '0.6.0' })
    const parsed = parseFriendShareBundle(JSON.stringify(bundle))
    expect(parsed.doc.key).toBe('pob2:deadbeef0123456789abcdef')
    expect(parsed.doc.url).toBe('')
    expect(parsed.doc.tags).toEqual(['PoB2', 'Sorceress'])
  })

  it('strictly strips local PC file paths, EE2 config paths, and private character/window metadata', () => {
    const leakyDoc = {
      ...makeGuideDoc(),
      heroImage: 'file:///C:/Users/secret/avatar.png',
      configPath: 'C:\\Users\\secret\\AppData\\Roaming\\exiled-exchange-2\\config.json',
      clientLogPath: 'C:\\Program Files (x86)\\Steam\\Client.txt',
      plannerProgressById: { old: { variant: 0 } }
    } as unknown as GuideDoc

    const leakyEntry = {
      ...makeEntry(),
      windowBounds: { x: 100, y: 200, width: 800, height: 600 },
      characterName: 'PrivateAccountChar',
      customConfigPath: 'C:\\Users\\secret\\ee2.json'
    } as unknown as LibraryEntry

    const bundle = createFriendShareBundle({
      doc: leakyDoc,
      entry: leakyEntry,
      league: 'Standard',
      appVersion: '0.6.0'
    })

    const serialized = JSON.stringify(bundle)
    expect(serialized).not.toContain('C:\\Users')
    expect(serialized).not.toContain('configPath')
    expect(serialized).not.toContain('clientLogPath')
    expect(serialized).not.toContain('windowBounds')
    expect(serialized).not.toContain('PrivateAccountChar')
    expect(serialized).not.toContain('plannerProgressById')
    expect(bundle.doc.heroImage).toBeUndefined()

    // Parsing a tampered bundle with extra private fields strips them too
    const tampered = JSON.stringify({
      ...bundle,
      character: { name: 'Injected' },
      settings: { ee2: { customConfigPath: 'C:\\secret' } },
      doc: { ...bundle.doc, localFile: 'C:\\secret\\file.xml' }
    })
    const sanitized = parseFriendShareBundle(tampered)
    expect(JSON.stringify(sanitized)).not.toContain('Injected')
    expect(JSON.stringify(sanitized)).not.toContain('C:\\secret')
  })

  it('rejects oversized, malformed, wrong-version, and unsafe-URL bundles', () => {
    const huge = 'x'.repeat(MAX_SHARE_BUNDLE_BYTES + 10)
    expect(() => parseFriendShareBundle(huge)).toThrow(/size|limit|4 MiB|large/i)
    expect(() => parseFriendShareBundle('{not valid json')).toThrow(/JSON|bundle/i)
    expect(() => parseFriendShareBundle(JSON.stringify({ app: 'Other', version: 1 }))).toThrow(/share bundle/i)

    const base = createFriendShareBundle({
      doc: makeGuideDoc(),
      entry: makeEntry(),
      appVersion: '0.6.0'
    })

    // Evil javascript: URL on guide key
    expect(() =>
      parseFriendShareBundle(
        JSON.stringify({ ...base, doc: { ...base.doc, url: 'javascript:alert(1)' } })
      )
    ).toThrow(/build|url|invalid/i)

    // Path traversal key
    expect(() =>
      parseFriendShareBundle(
        JSON.stringify({ ...base, doc: { ...base.doc, key: '../../etc/passwd' } })
      )
    ).toThrow(/key|invalid/i)

    // Wrong version
    expect(() => parseFriendShareBundle(JSON.stringify({ ...base, version: 99 }))).toThrow(/version|bundle/i)
  })

  it('produces clean filename slugs', () => {
    expect(shareBundleSlug('Spark Stormweaver (Lv 92)!')).toBe('spark-stormweaver-lv-92')
    expect(shareBundleSlug('   ')).toBe('poe2-build')
  })
})
