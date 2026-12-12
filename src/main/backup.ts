import { readVitals } from '@shared/my-exile'
import { isCategory } from '@shared/economy'
import { samePin } from '@shared/hud-pins'
import { PEEK_OPACITY_MAX, PEEK_OPACITY_MIN } from '@shared/peek'
import { GEAR_SLOT_KEYS } from '@shared/poe2-types'
import {
  DEFAULT_CHARACTER,
  POE2_ACCENTS,
  type Character,
  type LibraryEntry,
  type Pin,
  type Settings
} from '@shared/types'
import { parsePoe2Clipboard } from './poe2/clipboard-parser'

type Guides = readonly Pick<LibraryEntry, 'key' | 'variants'>[]
type RecordData = Record<string, unknown>

const record = (v: unknown): v is RecordData => !!v && typeof v === 'object' && !Array.isArray(v)
const index = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
const label = (v: unknown, max: number) =>
  typeof v === 'string' && v.length <= max && !/[\x00-\x1f\x7f]/.test(v) ? v.trim() : ''
const leagueName = (v: unknown) => {
  const name = label(v, 80)
  return name.includes('|') ? '' : name
}

const liveIds = new Set(['live-play', 'live-route', 'live-journey', 'live-market'])

function restoredPin(raw: RecordData, id: string, guides: Guides): Pin | undefined {
  const kind = raw.kind
  if (typeof kind !== 'string' || (liveIds.has(id) && id !== 'live-' + kind)) return
  switch (kind) {
    case 'play':
    case 'route':
    case 'journey':
      return { id: 'live-' + kind, kind }
    case 'market': {
      const league = leagueName(raw.league)
      if (!league || !isCategory(raw.category) || !Array.isArray(raw.watch)) return
      const watch = new Set<string>()
      for (const row of raw.watch.slice(0, 100)) {
        const key = label(row, 512)
        if (!key) return
        watch.add(key)
        if (watch.size === 6) break
      }
      if (!watch.size) return
      return { id: 'live-market', kind, league, category: raw.category, watch: [...watch] }
    }
    case 'text': {
      const title = label(raw.title, 512)
      const body = typeof raw.body === 'string' ? raw.body.slice(0, 600) : ''
      if (!title || !body.trim() || body.includes('\0')) return
      // Like deleting a guide, keep its standalone text without the missing link.
      const guide = guides.find((g) => g.key === raw.guideKey)
      return { id, kind, title, body, ...(guide ? { guideKey: guide.key } : {}) }
    }
    case 'mynotes':
    case 'gear':
    case 'quests':
    case 'skills': {
      const guide = guides.find((g) => g.key === raw.guideKey)
      if (!guide) return
      const guideKey = guide.key
      if (kind === 'mynotes') return { id, kind, guideKey }
      const variant = raw.variant
      if (!index(variant) || !guide.variants.some((v) => v.index === variant)) return
      if (kind === 'skills' && raw.stepIndex !== undefined) {
        if (!index(raw.stepIndex)) return
        return { id, kind, guideKey, variant, stepIndex: raw.stepIndex }
      }
      return { id, kind, guideKey, variant }
    }
  }
}

/** Merge in backup order without evicting the user's existing HUD cards. */
export function restorePins(raw: unknown, guides: Guides, existing: readonly Pin[] = [], limit = 12): Pin[] {
  const capacity = index(limit) ? Math.min(12, limit) : 12
  const result = existing.slice(0, capacity)
  if (!Array.isArray(raw)) return result
  const used = new Set(result.map((p) => p.id))
  for (const value of raw.slice(0, 500)) {
    if (result.length >= capacity) break
    if (!record(value)) continue
    const id = label(value.id, 512)
    if (!id || used.has(id)) continue
    const pin = restoredPin(value, id, guides)
    if (
      !pin ||
      used.has(pin.id) ||
      result.some((p) => samePin(p, pin) || (liveIds.has(pin.id) && p.kind === pin.kind))
    )
      continue
    result.push(pin)
    used.add(id)
    used.add(pin.id)
  }
  return result
}

/** Only copy appearance fields. Leave device configuration, input hooks,
 * startup choices and permissions unchanged. */
export function portableSettings(raw: unknown): Partial<Settings> {
  const patch: Partial<Settings> = {}
  if (!record(raw)) return patch
  const accent = POE2_ACCENTS.find((value) => value === raw.accent)
  if (accent) patch.accent = accent
  if (typeof raw.colorAid === 'boolean') patch.colorAid = raw.colorAid
  if (typeof raw.reduceMotion === 'boolean') patch.reduceMotion = raw.reduceMotion
  for (const [key, low, high] of [
    ['uiScale', 0.8, 1.4],
    ['panelWidth', 420, 1100],
    ['panelOpacity', 0.6, 1],
    ['fadeWhilePlaying', 0.25, 1],
    ['peekOpacity', PEEK_OPACITY_MIN, PEEK_OPACITY_MAX]
  ] as const) {
    const n = raw[key]
    if (typeof n === 'number' && n >= low && n <= high) patch[key] = n
  }
  return patch
}

// Only inspect the parser's newly created values, never walk arbitrary input.
function safeNumbers(value: unknown): boolean {
  if (typeof value === 'number') return Number.isSafeInteger(Math.trunc(value))
  return !value || typeof value !== 'object' || Object.values(value).every(safeNumbers)
}

function equippedItems(raw: unknown): Character['equipped'] {
  const equipped: Character['equipped'] = {}
  if (!record(raw)) return equipped
  for (const slot of GEAR_SLOT_KEYS) {
    const saved = raw[slot]
    if (!record(saved) || typeof saved.raw !== 'string') continue
    const text = saved.raw
    if (
      text.length > 16000 ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text) ||
      !/^[ \t]*-{6,}[ \t]*$/m.test(text) ||
      text.match(/^[ \t]*Rarity:/gim)?.length !== 1
    )
      continue
    // Ignore all saved derived fields, especially slot choices and modifiers.
    const item = parsePoe2Clipboard(text)
    if (
      item?.kind === 'equipment' &&
      !item.unidentified &&
      item.slotCandidates.includes(slot) &&
      ['normal', 'magic', 'rare', 'unique'].includes(item.rarity) &&
      safeNumbers(item)
    )
      equipped[slot] = item
  }
  return equipped
}

/** Missing or malformed profiles never turn into an instruction to clear the
 * player's character. Optional fields are reconstructed independently. */
export function portableCharacter(raw: unknown, guides: Guides): Character | undefined {
  if (
    !record(raw) ||
    typeof raw.name !== 'string' ||
    typeof raw.className !== 'string' ||
    !index(raw.level) ||
    raw.level < 1 ||
    raw.level > 100
  )
    return

  const spirit = record(raw.spirit) ? raw.spirit : {}
  const res = record(raw.resistances) ? raw.resistances : {}
  const attrs = record(raw.attributes) ? raw.attributes : {}
  const stat = (value: unknown) => (index(value) ? value : 0)
  const resistance = (value: unknown) =>
    typeof value === 'number' && Number.isSafeInteger(value) ? value : 0
  const character: Character = {
    name: label(raw.name, 40),
    className: label(raw.className, 40),
    level: raw.level,
    spirit: {
      total: index(spirit.total) ? spirit.total : DEFAULT_CHARACTER.spirit.total,
      reserved: stat(spirit.reserved),
      ...(index(spirit.total) && typeof spirit.manual === 'boolean' ? { manual: spirit.manual } : {})
    },
    attributes: { str: stat(attrs.str), dex: stat(attrs.dex), int: stat(attrs.int) },
    resistances: {
      fire: resistance(res.fire),
      cold: resistance(res.cold),
      lightning: resistance(res.lightning),
      chaos: resistance(res.chaos)
    },
    equipped: equippedItems(raw.equipped)
  }
  const stats = readVitals(raw.playerStats)
  if (Object.keys(stats).length) {
    character.playerStats = stats
    if (index(raw.statsAt) && raw.statsAt > 0) character.statsAt = raw.statsAt
  }
  const asc = label(raw.ascendancy, 80)
  const league = leagueName(raw.league)
  if (asc) character.ascendancy = asc
  if (league) character.league = league
  if (index(raw.updatedAt)) character.updatedAt = raw.updatedAt
  const followed = guides.find((g) => g.key === raw.followingKey)
  if (followed?.variants.length) {
    character.followingKey = followed.key
    if (index(raw.followingVariant) && followed.variants.some((v) => v.index === raw.followingVariant))
      character.followingVariant = raw.followingVariant
  }
  return character
}
