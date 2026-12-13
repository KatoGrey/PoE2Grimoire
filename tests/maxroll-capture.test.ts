import { describe, expect, it } from 'vitest'
import {
  attachPlannerToGuide,
  guideFromLoaderData,
  guideFromPlannerResponse,
  guideFromRemixData
} from '../src/main/maxroll/capture'
import { extractRemixContext, Importer, ImportError } from '../src/main/maxroll/importer'
import type { Poe2GameDataKind } from '@shared/poe2-types'

const NOW = 1_740_000_000_000

function makeRawPlannerData() {
  return {
    activeProfile: 1,
    lootfilterLinks: [
      { name: 'NeverSink Strict', url: 'https://www.filterblade.xyz/?profile=arc' }
    ],
    globalNotes: { intro: 'Stack mana and shock magnitude.' },
    noteLists: { leveling: ['Act 1: Grab Spark early'] },
    items: {
      '417': {
        id: 417,
        base: 'Metadata/Items/Weapons/TwoHandWeapons/Staves/Staff20',
        name: 'Storm Conduit',
        ilvl: 82,
        quality: 20,
        rarity: 2,
        flags: 5,
        sockets: ['Metadata/Items/SoulCores/RuneLightningGreater']
      },
      '418': {
        id: '418',
        base: 'Metadata/Items/Armours/BodyArmours/BodyInt16',
        name: 'Ghostwrithe',
        rarity: 'unique',
        unique: 'ghostwrithe'
      }
    },
    profiles: [
      {
        id: 'p-hidden',
        name: 'Scratchpad',
        hidden: true,
        class: 'Sorceress',
        ascendancy: 'Stormweaver',
        level: 10
      },
      {
        id: 'p-campaign',
        name: 'Campaign',
        class: 'Sorceress',
        ascendancy: 'Stormweaver',
        version: '0.2.0',
        level: 65,
        equipment: {
          active: 0,
          variants: [
            {
              name: 'Act 3',
              items: { Weapon: 417, BodyArmour: '418' },
              priority: {
                Weapon: {
                  required: [{ id: 'lightning_spell_skill_gem_level_+', rank: 1, min: 3 }],
                  optional: [{ id: 'spell_damage_pct', rank: 2 }]
                }
              }
            }
          ]
        },
        skills: {
          step: 0,
          steps: [
            {
              name: 'Level 2: Clearfell',
              minLevel: 2,
              skills: [
                {
                  gems: [
                    { id: 'Metadata/Items/Gems/SkillGemArc', level: 11, quality: 20 },
                    { id: 'Metadata/Items/Gems/SupportGemArcaneTempoTwo' }
                  ],
                  weaponSet: 1
                }
              ]
            }
          ]
        },
        passives: {
          active: 0,
          variants: [
            {
              name: 'Leveling Tree',
              history: [{ name: 'Start', add: [101, 102], remove: [], set1: [103], set2: [104] }],
              attributes: { '102': 2 },
              jewels: { '2491': 418 }
            }
          ]
        },
        atlas: { variants: [{ name: 'Early Maps', nodes: [9001, 9002] }] },
        questMods: { act1: 'king_in_the_mists_spirit', act3: 'venom_draught_stun' },
        skillRotations: [
          { name: 'Bossing', steps: [{ skill: 'Orb of Storms' }, { skill: 'Arc' }] }
        ],
        gggBuildId: 'ggg-arc-123',
        widgetNotes: { skills: 'Keep Archmage toggled on once you hit 100 Spirit.' }
      },
      {
        id: 'p-endgame',
        name: 'Endgame',
        class: 'Sorceress',
        ascendancy: 'Stormweaver',
        version: '0.2.0',
        level: 95,
        equipment: { variants: [{ name: 'Endgame', items: { Weapon: 417, BodyArmour: '418' } }] },
        skills: { steps: [] },
        passives: { variants: [] }
      }
    ]
  }
}

function makePlannerApiResponse(stringifyData = true) {
  const data = makeRawPlannerData()
  return {
    id: 'ir20u90w',
    name: 'Arc Stormweaver',
    class: 'Stormweaver',
    date: '2026-04-10T18:22:00.000Z',
    season: '0.2.0',
    category: 'endgame',
    user: { username: 'CrouchingTuna' },
    data: stringifyData ? JSON.stringify(data) : data
  }
}

function makeGuideRemixContext(opts?: { embedProfile?: boolean; category?: string }) {
  const embedProfile = opts?.embedProfile ?? true
  const category = opts?.category ?? 'Build Guides'
  return {
    state: {
      loaderData: {
        'branch-posts': {
          post: {
            slug: 'arc-stormweaver-build-guide',
            title: 'Arc Stormweaver Build Guide',
            category,
            author: { name: 'CrouchingTuna' },
            modifiedIso: '2026-04-12T12:00:00Z',
            featuredImage: 'https://assets-ng.maxroll.gg/poe2/guides/arc-stormweaver.webp',
            tags: ['poe2/league-starter', 'Endgame'],
            taxonomies: {
              category: [category],
              classes: ['poe2/stormweaver'],
              metas: ['poe2/bossing'],
              playstyle: ['poe2/caster'],
              gameVersion: ['0.2.0']
            },
            tableOfContents: {
              items: [
                { id: 'overview', title: 'Overview' },
                { id: 'skills', title: 'Skills & Supports' },
                { id: 'gear', title: 'Gear Progression' }
              ]
            },
            gutenbergBlock: [
              {
                blockName: 'maxroll/planner-page',
                attributes: {
                  link: 'https://maxroll.gg/poe2/planner/ir20u90w#2'
                },
                ...(embedProfile ? { plannerProfile: makePlannerApiResponse(true) } : {})
              }
            ]
          }
        }
      }
    }
  }
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' }
  })
}

function htmlResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8' }
  })
}

describe('guideFromLoaderData', () => {
  it('parses full window.__remixContext guide payload with embedded planner profile', () => {
    const url = 'https://maxroll.gg/poe2/build-guides/arc-stormweaver-build-guide'
    const doc = guideFromLoaderData(makeGuideRemixContext({ embedProfile: true }), url, NOW)

    expect(doc).not.toBeNull()
    expect(doc!.key).toBe('guide:arc-stormweaver-build-guide')
    expect(doc!.slug).toBe('arc-stormweaver-build-guide')
    expect(doc!.title).toBe('Arc Stormweaver Build Guide')
    expect(doc!.author).toBe('CrouchingTuna')
    expect(doc!.updated).toBe('2026-04-12T12:00:00Z')
    expect(doc!.heroImage).toBe('https://assets-ng.maxroll.gg/poe2/guides/arc-stormweaver.webp')
    expect(doc!.className).toBe('Sorceress')
    expect(doc!.ascendancy).toBe('Stormweaver')
    expect(doc!.patch).toBe('0.2.0')
    expect(doc!.tags).toEqual(expect.arrayContaining(['league-starter', 'Endgame', 'bossing', 'caster']))
    expect(doc!.toc).toEqual([
      { id: 'overview', title: 'Overview' },
      { id: 'skills', title: 'Skills & Supports' },
      { id: 'gear', title: 'Gear Progression' }
    ])
    expect(doc!.plannerId).toBe('ir20u90w')
    // #2 means 2nd visible profile (index 2, skipping hidden index 0)
    expect(doc!.defaultVariant).toBe(2)
    expect(doc!.profile?.id).toBe('ir20u90w')
    expect(doc!.profile?.data.profiles).toHaveLength(3)
    expect(doc!.capturedAt).toBe(NOW)
    expect(doc!.source).toBe('page')
  })

  it('parses direct route { post } payload with wpAuthor, date fallback, and planner ID without embedded profile', () => {
    const url = 'https://maxroll.gg/poe2/build-guides/spark-chronomancer'
    const directPayload = {
      post: {
        slug: 'spark-chronomancer',
        title: 'Spark Chronomancer',
        category: 'Build Guides',
        wpAuthor: { name: 'Raxxanterax' },
        date: '2026-04-01',
        gutenbergBlock: [
          {
            blockName: 'maxroll/planner-page',
            attributes: { link: 'https://maxroll.gg/poe2/planner/ir20u90w#2' }
          }
        ]
      }
    }

    const doc = guideFromLoaderData(directPayload, url, NOW)
    expect(doc).not.toBeNull()
    expect(doc!.author).toBe('Raxxanterax')
    expect(doc!.updated).toBe('2026-04-01')
    expect(doc!.plannerId).toBe('ir20u90w')
    expect(doc!.profile).toBeUndefined()
    // 0-based visible variant hint saved for later attachPlannerToGuide
    expect(doc!.defaultVariant).toBe(1)
  })

  it('returns null for non-build-guide posts without a planner block', () => {
    const url = 'https://maxroll.gg/poe2/news/patch-notes-0-2'
    const payload = {
      post: {
        slug: 'patch-notes-0-2',
        title: 'Patch 0.2 Notes',
        category: 'News',
        gutenbergBlock: []
      }
    }
    expect(guideFromLoaderData(payload, url, NOW)).toBeNull()
  })

  it('returns null cleanly on malformed inputs without throwing', () => {
    const url = 'https://maxroll.gg/poe2/build-guides/bad'
    expect(guideFromLoaderData(null, url, NOW)).toBeNull()
    expect(guideFromLoaderData(undefined, url, NOW)).toBeNull()
    expect(guideFromLoaderData('not an object', url, NOW)).toBeNull()
    expect(guideFromLoaderData([], url, NOW)).toBeNull()
    expect(guideFromLoaderData({ post: { slug: '', title: 'Missing slug' } }, url, NOW)).toBeNull()
    expect(guideFromLoaderData({ post: { slug: 'only-slug' } }, url, NOW)).toBeNull()
  })
})

describe('guideFromPlannerResponse', () => {
  it('parses PoE 2 planner API response with stringified JSON data and preserves numeric/string item IDs', () => {
    const url = 'https://maxroll.gg/poe2/planner/ir20u90w#1'
    const doc = guideFromPlannerResponse(makePlannerApiResponse(true), url, NOW)

    expect(doc).not.toBeNull()
    expect(doc!.key).toBe('planner:ir20u90w')
    expect(doc!.title).toBe('Arc Stormweaver')
    expect(doc!.plannerId).toBe('ir20u90w')
    expect(doc!.className).toBe('Sorceress')
    expect(doc!.ascendancy).toBe('Stormweaver')
    expect(doc!.author).toBe('CrouchingTuna')
    expect(doc!.patch).toBe('0.2.0')
    expect(doc!.updated).toBe('2026-04-10')
    expect(doc!.tags).toEqual(['Endgame'])
    // #1 selects 1st visible profile (index 1, skipping hidden index 0)
    expect(doc!.defaultVariant).toBe(1)

    const variant = doc!.profile!.data.profiles[1]
    expect(variant.equipment?.variants?.[0].items?.Weapon).toBe(417)
    expect(variant.equipment?.variants?.[0].items?.BodyArmour).toBe('418')
    expect(variant.skills?.steps?.[0].name).toBe('Level 2: Clearfell')
    expect(variant.passives?.variants?.[0].attributes?.['102']).toBe(2)
    expect(variant.gggBuildId).toBe('ggg-arc-123')
    expect(variant.questMods).toEqual({ act1: 'king_in_the_mists_spirit', act3: 'venom_draught_stun' })
    expect(variant.skillRotations).toHaveLength(1)
    expect(doc!.profile!.data.lootfilterLinks).toHaveLength(1)
  })

  it('accepts object data, normalizes array skills into { steps }, and unwraps Remix planner routes', () => {
    const raw = makePlannerApiResponse(false)
    const rawData = raw.data as ReturnType<typeof makeRawPlannerData>
    ;(rawData.profiles[1] as Record<string, unknown>).skills = [
      {
        name: 'Act 1',
        skills: [{ gems: ['Metadata/Items/Gems/SkillGemSpark'] }]
      }
    ]
    const wrapped = { state: { loaderData: { 'poe2planner-by-id': { profile: raw } } } }

    const doc = guideFromPlannerResponse(wrapped, 'https://maxroll.gg/poe2/planner/ir20u90w', NOW)
    expect(doc).not.toBeNull()
    expect(doc!.defaultVariant).toBe(1)
    expect(doc!.profile!.data.profiles[1].skills?.steps?.[0].name).toBe('Act 1')
  })

  it('does not mis-unwrap a direct planner response when user or data contains a nested profile object', () => {
    const raw = {
      ...makePlannerApiResponse(true),
      user: {
        username: 'CrouchingTuna',
        profile: { avatar: 'https://assets-ng.maxroll.gg/avatars/tuna.webp' }
      }
    }
    const doc = guideFromPlannerResponse(raw, 'https://maxroll.gg/poe2/planner/ir20u90w#1', NOW)
    expect(doc).not.toBeNull()
    expect(doc!.key).toBe('planner:ir20u90w')
    expect(doc!.author).toBe('CrouchingTuna')
    expect(doc!.defaultVariant).toBe(1)
  })

  it('returns null cleanly when data JSON is malformed or required fields are missing', () => {
    const url = 'https://maxroll.gg/poe2/planner/bad'
    expect(guideFromPlannerResponse(null, url, NOW)).toBeNull()
    expect(guideFromPlannerResponse({ id: 'bad', data: '{not-valid-json' }, url, NOW)).toBeNull()
    expect(guideFromPlannerResponse({ id: 'bad', data: { profiles: 'nope' } }, url, NOW)).toBeNull()
    expect(guideFromPlannerResponse({ name: 'No ID', data: { profiles: [] } }, url, NOW)).toBeNull()
  })
})

describe('guideFromRemixData & attachPlannerToGuide', () => {
  it('dispatches guide and planner Remix payloads and rejects unrelated payloads', () => {
    const guideDoc = guideFromRemixData(
      makeGuideRemixContext(),
      'https://maxroll.gg/poe2/build-guides/arc-stormweaver-build-guide',
      NOW
    )
    expect(guideDoc?.key).toBe('guide:arc-stormweaver-build-guide')

    const plannerDoc = guideFromRemixData(
      { profile: makePlannerApiResponse(true) },
      'https://maxroll.gg/poe2/planner/ir20u90w',
      NOW
    )
    expect(plannerDoc?.key).toBe('planner:ir20u90w')

    expect(guideFromRemixData({ unrelated: true }, 'https://maxroll.gg/poe2', NOW)).toBeNull()
  })

  it('attaches matching planner payload to a guide doc without mutating original and resolves #N variant', () => {
    const baseGuide = guideFromLoaderData(
      makeGuideRemixContext({ embedProfile: false }),
      'https://maxroll.gg/poe2/build-guides/arc-stormweaver-build-guide',
      NOW
    )!
    expect(baseGuide.profile).toBeUndefined()
    expect(baseGuide.plannerId).toBe('ir20u90w')
    // #2 link stored visible index 1 before profile arrived
    expect(baseGuide.defaultVariant).toBe(1)

    const merged = attachPlannerToGuide(baseGuide, makePlannerApiResponse(true), NOW + 5000)
    expect(merged).not.toBe(baseGuide)
    expect(baseGuide.profile).toBeUndefined()
    expect(merged.profile?.id).toBe('ir20u90w')
    // 2nd visible profile (visible index 1) resolves to actual index 2 (skipping hidden index 0)
    expect(merged.defaultVariant).toBe(2)
    expect(merged.capturedAt).toBe(NOW + 5000)
    expect(merged.title).toBe('Arc Stormweaver Build Guide')
  })

  it('returns guide unchanged when plannerId mismatches or planner payload is invalid', () => {
    const baseGuide = guideFromLoaderData(
      makeGuideRemixContext({ embedProfile: false }),
      'https://maxroll.gg/poe2/build-guides/arc-stormweaver-build-guide',
      NOW
    )!

    const wrongPlanner = { ...makePlannerApiResponse(true), id: 'different99' }
    expect(attachPlannerToGuide(baseGuide, wrongPlanner, NOW + 1000)).toBe(baseGuide)
    expect(attachPlannerToGuide(baseGuide, { broken: true }, NOW + 1000)).toBe(baseGuide)
  })

  it('clears stale pre-attach defaultVariant hint when attached planner has no visible variants', () => {
    const baseGuide = guideFromLoaderData(
      makeGuideRemixContext({ embedProfile: false }),
      'https://maxroll.gg/poe2/build-guides/arc-stormweaver-build-guide',
      NOW
    )!
    expect(baseGuide.defaultVariant).toBe(1)

    const allHiddenPlanner = {
      ...makePlannerApiResponse(false),
      data: {
        items: {},
        profiles: [
          { id: 'hidden-1', name: 'Draft 1', hidden: true },
          { id: 'hidden-2', name: 'Draft 2', hidden: true }
        ]
      }
    }

    const merged = attachPlannerToGuide(baseGuide, allHiddenPlanner, NOW + 2000)
    expect(merged.profile?.id).toBe('ir20u90w')
    expect(merged.defaultVariant).toBeUndefined()
    expect('defaultVariant' in merged).toBe(false)
    expect(baseGuide.defaultVariant).toBe(1)
  })
})

describe('extractRemixContext & Importer', () => {
  it('extracts window.__remixContext from HTML and returns null on missing or invalid JSON', () => {
    const ctx = makeGuideRemixContext()
    const html = `<!doctype html><html><body><script>window.__remixContext = ${JSON.stringify(ctx)};</script></body></html>`
    expect(extractRemixContext(html)).toEqual(ctx)

    const withTrailing = `<script>window.__remixContext = ${JSON.stringify({ ok: 1, note: 'use {braces}' })};window.__extra = true;</script>`
    expect(extractRemixContext(withTrailing)).toEqual({ ok: 1, note: 'use {braces}' })

    expect(extractRemixContext('<html><body>No context</body></html>')).toBeNull()
    expect(extractRemixContext('<script>window.__remixContext = {broken;</script>')).toBeNull()
  })

  it('imports a guide URL and automatically fetches & attaches its linked planner when not embedded', async () => {
    const requested: string[] = []
    const ctx = makeGuideRemixContext({ embedProfile: false })
    const html = `<html><script>window.__remixContext = ${JSON.stringify(ctx)};</script></html>`

    const fakeFetch: typeof fetch = async (input) => {
      const url = String(input)
      requested.push(url)
      if (url === 'https://maxroll.gg/poe2/build-guides/arc-stormweaver-build-guide') {
        return htmlResponse(html)
      }
      if (url === 'https://planners.maxroll.gg/profiles/poe2/ir20u90w') {
        return jsonResponse(makePlannerApiResponse(true))
      }
      return new Response('Not Found', { status: 404 })
    }

    const importer = new Importer(fakeFetch)
    const doc = await importer.importUrl('https://maxroll.gg/poe2/build-guides/arc-stormweaver-build-guide')

    expect(requested).toEqual([
      'https://maxroll.gg/poe2/build-guides/arc-stormweaver-build-guide',
      'https://planners.maxroll.gg/profiles/poe2/ir20u90w'
    ])
    expect(doc.source).toBe('import')
    expect(doc.key).toBe('guide:arc-stormweaver-build-guide')
    expect(doc.profile?.id).toBe('ir20u90w')
    expect(doc.defaultVariant).toBe(2)
  })

  it('keeps guide doc when secondary planner fetch fails and skips extra fetch when profile is already embedded', async () => {
    const noEmbedHtml = `<html><script>window.__remixContext = ${JSON.stringify(makeGuideRemixContext({ embedProfile: false }))};</script></html>`
    const partialFetch: typeof fetch = async (input) => {
      if (String(input).includes('/build-guides/')) return htmlResponse(noEmbedHtml)
      return new Response('unavailable', { status: 503 })
    }
    const guideOnly = await new Importer(partialFetch).importUrl(
      'https://maxroll.gg/poe2/build-guides/arc-stormweaver-build-guide'
    )
    expect(guideOnly.key).toBe('guide:arc-stormweaver-build-guide')
    expect(guideOnly.plannerId).toBe('ir20u90w')
    expect(guideOnly.profile).toBeUndefined()
    expect(guideOnly.source).toBe('import')

    const calls: string[] = []
    const embeddedHtml = `<html><script>window.__remixContext = ${JSON.stringify(makeGuideRemixContext({ embedProfile: true }))};</script></html>`
    const embeddedFetch: typeof fetch = async (input) => {
      calls.push(String(input))
      return htmlResponse(embeddedHtml)
    }
    const embeddedDoc = await new Importer(embeddedFetch).importUrl(
      'https://maxroll.gg/poe2/build-guides/arc-stormweaver-build-guide'
    )
    expect(calls).toEqual(['https://maxroll.gg/poe2/build-guides/arc-stormweaver-build-guide'])
    expect(embeddedDoc.profile?.id).toBe('ir20u90w')
  })

  it('imports a planner URL with variant hash via planners.maxroll.gg/profiles/poe2/<id>', async () => {
    const requested: string[] = []
    const fakeFetch: typeof fetch = async (input) => {
      const url = String(input)
      requested.push(url)
      if (url === 'https://planners.maxroll.gg/profiles/poe2/ir20u90w') {
        return jsonResponse(makePlannerApiResponse(true))
      }
      return new Response('Not Found', { status: 404 })
    }

    const importer = new Importer(fakeFetch)
    const doc = await importer.importUrl('https://maxroll.gg/poe2/planner/ir20u90w#2')

    expect(requested).toEqual(['https://planners.maxroll.gg/profiles/poe2/ir20u90w'])
    expect(doc.source).toBe('import')
    expect(doc.key).toBe('planner:ir20u90w')
    expect(doc.defaultVariant).toBe(2)
  })

  it('throws ImportError for non-PoE2 URLs, HTTP errors, and network failures', async () => {
    const failingFetch: typeof fetch = async () => {
      throw new Error('ECONNREFUSED')
    }
    const importer = new Importer(failingFetch)

    await expect(importer.importUrl('https://maxroll.gg/d4/build-guides/foo')).rejects.toThrow(ImportError)
    await expect(importer.importUrl('https://maxroll.gg/poe2/tierlists/leveling')).rejects.toThrow(ImportError)
    await expect(importer.importUrl('https://maxroll.gg/poe2/planner/ir20u90w')).rejects.toThrow(ImportError)

    const http404Fetch: typeof fetch = async () => new Response('missing', { status: 404 })
    await expect(new Importer(http404Fetch).importUrl('https://maxroll.gg/poe2/planner/ir20u90w')).rejects.toThrow(
      ImportError
    )
  })

  it('requests a cache-busted gem dictionary for the current tree even when fixed CDN URLs are stale', async () => {
    const seenUrls: string[] = []
    const cachedFetch: typeof fetch = async (input) => {
      const raw = String(input)
      seenUrls.push(raw)
      const url = new URL(raw)
      if (!url.pathname.endsWith('/data.min.json')) return new Response(null, { status: 404 })
      const fresh = url.searchParams.get('v') === '405' && Boolean(url.searchParams.get('t'))
      return jsonResponse({ defaultVersion: fresh ? 405 : 404 })
    }
    const data = await new Importer(cachedFetch).fetchGameData()
    expect(data.data).toEqual({ defaultVersion: 405 })
    expect(seenUrls.some((u) => u.includes('data.min.json?v=405&t='))).toBe(true)
  })

  it('fetches all 6 PoE 2 game data files and supports partial availability gracefully', async () => {
    const fixtures: Record<string, unknown> = {
      'https://assets-ng.maxroll.gg/poe2planner/game/data.min.json': { version: '0.2.1', active_skills: {} },
      'https://assets-ng.maxroll.gg/poe2planner/game/tree405.json': { passive_skills: {} },
      'https://assets-ng.maxroll.gg/poe2planner/game/endgame.json': { maps: {} },
      'https://assets-ng.maxroll.gg/poe2planner/game/gemAcquisition.min.json': { Arc: { kind: 'skill', tier: 5 } },
      'https://assets-ng.maxroll.gg/poe2planner/game/trade_stats.json': { stats: {} },
      'https://assets-ng.maxroll.gg/poe2planner/game/uniques.json': { ghostwrithe: { name: 'Ghostwrithe' } }
    }

    const fullFetch: typeof fetch = async (input) => {
      const payload = fixtures[String(input)]
      return payload ? jsonResponse(payload) : new Response('not found', { status: 404 })
    }

    const full = await new Importer(fullFetch).fetchGameData()
    expect(full.version).toBe('0.2.1')
    const expectedKinds: Poe2GameDataKind[] = ['data', 'tree', 'endgame', 'gemAcquisition', 'tradeStats', 'uniques']
    for (const kind of expectedKinds) {
      expect(full[kind]).toBeDefined()
    }

    // Partial availability: endgame.json 404s, others still return cleanly
    const partialFetch: typeof fetch = async (input) => {
      const url = String(input)
      if (url.endsWith('endgame.json')) return new Response('not found', { status: 404 })
      const payload = fixtures[url]
      return payload ? jsonResponse(payload) : new Response('not found', { status: 404 })
    }
    const partial = await new Importer(partialFetch).fetchGameData()
    expect(partial.version).toBe('0.2.1')
    expect(partial.data).toBeDefined()
    expect(partial.endgame).toBeUndefined()

    // Total outage throws ImportError
    const downFetch: typeof fetch = async () => new Response('down', { status: 503 })
    await expect(new Importer(downFetch).fetchGameData()).rejects.toThrow(ImportError)
  })
})
