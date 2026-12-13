import type { ParsedEquipment } from '@shared/poe2-types'
import type { VisibleStat } from '@shared/field-read'
import { resolveSlotCandidates, weaponDamage } from '../poe2/clipboard-parser'
import { completeMeasures, gearChanges } from '@shared/gear-measures'
import type { TextLine } from './hover'

/** PoE centres lines on their own tooltip. Exclude the neighbour before
 * checking the vertical gap, or a second column can bridge two tooltips. */
export function gearColumn(title: TextLine, lines: TextLine[], isTitle?: (text: string) => boolean) {
  const cx = title.x + title.width / 2
  const h = Math.max(10, title.height)
  const column = lines.filter(line => line.y > title.y + title.height * 0.45 &&
    line.y - title.y < h * 37 && Math.abs(line.x + line.width / 2 - cx) <= h * 3.8)
    .sort((a,b) => a.y - b.y || a.x - b.x)
  const result: TextLine[] = []
  const headers = new Set<string>()
  let sawBonus = false
  let bottom = title.y + title.height
  for (const line of column) {
    if (line.y - bottom > Math.max(45, h * 2.7)) break
    const text = line.text.trim().toLowerCase()
    // A wrapped condition can end in an item class or a complete base name.
    // Keep it attached so measureLines can discard the conditional modifier.
    const continuation = sawBonus && condition.test(text)
    if (text === title.text.trim().toLowerCase() || (!continuation && isTitle?.(text))) break
    const header = /^(requires?|requirements?|item level|item class|rarity|quality)\b/.exec(text)?.[1]
    if (header && headers.has(header)) break
    if (header) headers.add(header)
    // Even without the base index, an equipment class after affixes starts a new tooltip.
    if (sawBonus && !continuation && /^[a-z'’ -]+$/.test(text) && !/\benergy shield$/.test(text) &&
      resolveSlotCandidates(text.split(' ').at(-1)!).length) break
    if (bonus.test(text)) sawBonus = true
    result.push(line)
    bottom = Math.max(bottom, line.y + line.height)
  }
  return result.slice(0, 40)
}

function clean(raw: string) {
  // Repair unambiguous dropped small-cap initials. Never manufacture digits.
  return raw.trim().toLowerCase().replace(/[−–—]/g, '-').replace(/\s+/g, ' ')
    .replace(/\s*\((?:augmented|implicit|enchant|rune|fractured|desecrated|crafted)\)$/, '')
    .replace(/^([+-])\s+(?=\d)/, '$1').replace(/(\d) %/g, '$1%')
    .replace(/\bto evel of /, 'to level of ').replace(/% ncreased /, '% increased ')
}

const condition = /^(?:while|when|if|per|during|against|on|with|for|to enemies|of nearby|recently|unless|after|before)\b/
const property = /^(armour|evasion(?: rating)?|energy shield|block chance|chance to block|spirit)\s*:?\s*(\d{1,5})%?$/
const damage = /^(physical|chaos|elemental|fire|cold|lightning) damage\s*:?\s*(.*)$/
const bonus = /^[+-]?\d{1,4}(?:\.\d{1,2})?%? (?:to |increased |reduced |faster |more |less )/
const extraStats: Record<string, string> = {
  'critical hit chance': 'Crit chance', 'critical strike chance': 'Crit chance',
  'critical damage bonus': 'Crit damage', 'physical damage': 'Physical damage',
  'elemental damage with attacks': 'Elemental attack damage',
  'energy shield': 'Increased ES', armour: 'Increased armour',
  'evasion rating': 'Increased evasion', 'rarity of items found': 'Item rarity',
  'accuracy rating': 'Increased accuracy', 'maximum life': 'Increased life'
}

function extraRow(text: string): VisibleStat | undefined {
  const accuracy = /^\+?(\d{1,5}) to accuracy rating$/.exec(text)
  if (accuracy) return { label: 'Accuracy', value: +accuracy[1] }
  const roll = /^(\d{1,4}(?:\.\d{1,2})?)% increased ([a-z ]+)$/.exec(text)
  if (roll && Object.hasOwn(extraStats, roll[2])) return { label: extraStats[roll[2]], value: +roll[1], unit: '%' }
}

function amount(raw: string) {
  let value = 0
  for (const range of raw.split(/,\s*/)) {
    const match = /^(\d{1,5})\s*-\s*(\d{1,5})$/.exec(range)
    if (!match || +match[1] > +match[2]) return
    value += (+match[1] + +match[2]) / 2
  }
  return value
}

export function measureLines(lines: TextLine[]) {
  const item: ParsedEquipment = {
    kind: 'equipment', raw: '', name: '', itemClass: '', baseType: '', rarity: 'rare', sockets: 0,
    slotCandidates: [], runes: [], enchants: [], requirements: {}, implicits: [], explicits: [],
    fractured: [], desecrated: [], corrupted: false
  }
  const words = lines.map(line => clean(line.text))
  const rows: VisibleStat[] = []
  if (words.some(w => /^unidentified\b/.test(w))) {
    item.unidentified = true
    return { item, rows, incomplete: false }
  }
  const seen = new Map<string, TextLine>()
  const ranges = new Map<string, number>()
  let aps: number | undefined, critChance: number | undefined
  let incomplete = false, invalidDamage = false
  const defences: NonNullable<ParsedEquipment['defences']> = {}
  for (let i = 0; i < words.length; i++) {
    let text = words[i]
    // Overlapping boxes can be a duplicate read. Equal affixes in separate
    // sections (e.g. implicit and explicit fire resistance) both contribute.
    const previous = seen.get(text)
    if (previous && lines[i].y - previous.y < Math.min(previous.height, lines[i].height) * 0.55) continue
    seen.set(text, lines[i])
    const prop = property.exec(text)
    if (prop) {
      const value = +prop[2]
      if (prop[1] === 'spirit') item.spirit ??= value
      else if (prop[1] === 'energy shield') defences.energyShield ??= value
      else if (prop[1] === 'armour') defences.armour ??= value
      else if (prop[1].startsWith('evasion')) defences.evasion ??= value
      else if (value <= 100) defences.block ??= value
      continue
    }
    const hit = damage.exec(text)
    if (hit) {
      const avg = amount(hit[2])
      if (avg === undefined || ranges.has(hit[1])) invalidDamage = true
      else ranges.set(hit[1], avg)
      continue
    }
    if (/^attacks per second\b/.test(text)) {
      const rate = /^attacks per second\s*:?\s*(\d{1,2}(?:\.\d{1,3})?)$/.exec(text)
      if (!rate || aps !== undefined || +rate[1] > 12 || +rate[1] < 0.1) invalidDamage = true
      else aps = +rate[1]
      continue
    }
    const crit = /^critical (?:hit|strike) chance\s*:?\s*(\d+(?:\.\d+)?)%$/.exec(text)
    if (crit && +crit[1] <= 100) { critChance = +crit[1]; continue }
    if (!bonus.test(text)) {
      // Keep the stat identity when OCR mangles or entirely drops the number.
      // A placeholder invalidates only the aggregates that this roll could affect.
      const unread = /^(?:[+\-?#\dtiol][^\s]*\s+|%\s*)?((?:to|increased|reduced) .+)$/.exec(text)
      if (unread) {
        const percent = /%|resistances?$|^(?:increased|reduced) /.test(text)
        item.explicits.push((percent ? '#% ' : '# ') + unread[1])
      }
      if (unread || /^(?:[+\d-]|[tiol]\d)/.test(text)) incomplete = true
      continue
    }

    // Only join an unfinished stat with an adjacent continuation. A different
    // modifier or a conditional tail must never become an unconditional bonus.
    const next = words[i + 1]
    if (next && lines[i + 1].y - lines[i].y - lines[i].height <= lines[i].height * 1.45) {
      if (condition.test(next)) { incomplete = true; i++; continue }
      if (/\b(?:to|maximum|level of all(?: [a-z]+){0,3}|increased|resistance to|and)$/.test(text) &&
        !/skills?$/.test(text) && /^(?:life|mana|spirit|resistances?|(?:[a-z]+ ){0,3}(?:skills?|speed|rating|shield|resistance|life|mana))$/.test(next)) {
        text += ' ' + next
        i++
      }
    }
    if (/\b(?:while|when|if|per|during|against|recently|on kill|on hit|unless)\b/.test(text)) continue
    if (/level of /.test(text) && !/level of (?:[a-z]+ ){0,5}skills?(?: gems?)?$/.test(text)) { incomplete = true; continue }
    item.explicits.push(text)
    const extra = extraRow(text)
    if (extra) rows.push(extra)
  }

  if (Object.keys(defences).length) item.defences = defences
  if (ranges.has('elemental') && ['fire','cold','lightning'].some(key => ranges.has(key))) invalidDamage = true
  if (!invalidDamage && aps && ranges.size) item.weaponDps = weaponDamage({
    aps, critChance, physAvg: ranges.get('physical') ?? 0, chaosAvg: ranges.get('chaos') ?? 0,
    eleAvg: ['elemental','fire','cold','lightning'].reduce((n,key) => n + (ranges.get(key) ?? 0), 0)
  })
  const measured: VisibleStat[] = gearChanges(item, completeMeasures(item)).map(({ label, after, unit }) => ({ label, value: after, unit }))
  return { item, rows: [...measured, ...rows], incomplete: incomplete || invalidDamage || (!!ranges.size && !aps) }
}

export function readGearTooltip(title: TextLine, lines: TextLine[], isTitle?: (text: string) => boolean) {
  return measureLines(gearColumn(title, lines, isTitle))
}
