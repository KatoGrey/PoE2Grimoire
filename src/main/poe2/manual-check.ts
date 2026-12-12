import { copiedStack } from '@shared/price'
import { declaredVariant } from '@shared/comparables'
import { listedPrice } from '../live/exchange-history'
import { isPoe2ClipboardText, parsePoe2Clipboard } from './clipboard-parser'

// The preview and the main-process handler validate independently. Never truncate
// a paste to fit the limit, as this could drop a second item or its price note.
export const maxItemText = 16000
const reject = (error: string) => ({ ok: false as const, error })
const incomplete = 'Paste one complete English item, including its rarity, name and stats.'

export function parseManualCheck(input: unknown, league: string) {
  if (typeof input !== 'string') return reject(incomplete)
  if (input.length > maxItemText) return reject('Item text is too long. Paste a single item.')
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(input)) return reject(incomplete)
  const lines = input.trim().split(/\r\n?|\n/).map((line) => line.trim()).filter(Boolean)
  if (lines.length > 250 || lines.some((line) => line.length > 1000)) return reject(incomplete)
  const classes = lines.filter((s) => /^Item Class(?:es)?\s*:/i.test(s))
  const rarities = lines.filter((s) => /^Rarity\s*:/i.test(s))
  if (classes.length > 1 || rarities.length > 1)
    return reject('More than one item detected. Check one item at a time.')
  if (!/^Rarity:\s*(?:Currency|Gem|Normal|Magic|Rare|Unique(?: \(Foil\))?|Relic|Quest)$/i.test(rarities[0]))
    return reject(incomplete)
  const tags = lines.filter((s) => /^League:/i.test(s))
  if (tags.length > 1 || (tags.length && tags[0].slice(7).trim() !== league))
    return reject('The league in this item does not match ' + league + '.')
  const body = lines.filter((s) => !/^League:/i.test(s))
  const header = body.findIndex((s) => /^-{6,}$/.test(s))
  if (header < 2 || header > classes.length + 3) return reject(incomplete)
  const text = body.join('\n')
  const item = parsePoe2Clipboard(text)
  if (!item) return reject(incomplete)
  const names = header - classes.length - 1
  if (item.kind === 'equipment') {
    if (!['normal', 'magic', 'rare', 'unique'].includes(item.rarity)) return reject(incomplete)
    if (!item.unidentified && (item.rarity === 'rare' || item.rarity === 'unique') && names !== 2)
      return reject('Include both the item name and the base type above the first divider.')
  } else if (item.kind !== 'waystone' && names !== 1) return reject(incomplete)
  // With an explicit class the general parser is intentionally permissive.
  // Require a recognizable game property for free-form manual input as well.
  if (!isPoe2ClipboardText(body.slice(classes.length).join('\n'))) return reject(incomplete)
  const stack = copiedStack(item)
  const stackable = item.kind === 'currency' && /^Stackable Currency$/i.test(item.itemClass)
  if (!stack && (stackable || body.some((s) => /^Stack Size:/i.test(s))))
    return reject('Check the stack size. Use one line such as “Stack Size: 3/10”.')
  const levels = body.filter((s) => /^Item Level:/i.test(s))
  if (levels.length > 1 || (levels.length && !/^Item Level:\s*[1-9]\d{0,2}$/i.test(levels[0])))
    return reject('Include one valid item level.')
  if (declaredVariant(text) === null) return reject('Keep a single, non-empty variant label.')
  const notes = body.filter((s) => /^(?:Note:|Price:|~price\b|~b\/o\b)/i.test(s))
  const asking = listedPrice(text)
  if (notes.length > 1 || (notes.length && !/^Note:(?!\s*~)/i.test(notes[0]) && !asking))
    return reject('Include a single asking price such as “Note: ~price 2 divine”.')
  return { ok: true as const, item, stack, asking }
}
