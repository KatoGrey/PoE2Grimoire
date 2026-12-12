import { declaredVariant, parseAsk, specialEdition, type PricedExample } from '@shared/comparables'
// The game clipboard parser has no Node, Electron or network dependencies.
import { parsePoe2Clipboard } from '../../../main/poe2/clipboard-parser'

export const maxPaste = 32000
export const maxExamples = 20

/** Accept only a full gear description plus one explicitly labelled asking price.
 * No scraping, automatic clipboard reads or retention of the pasted block. */
export function parseListingBlocks(text: string, league: string, at = Date.now()) {
  const listings: PricedExample[] = []
  const errors: string[] = []
  const invalid = (message: string) => ({ listings, errors: [message] })
  if (!league.trim()) return invalid('Choose a league first.')
  if (text.length > maxPaste) return invalid('Paste fewer listings at once.')
  const blocks = text
    .replace(/\r\n?/g, '\n')
    .trim()
    .split(/(?=^Item Class(?:es)?:)/im)
  if (blocks.length > maxExamples) return invalid('Paste up to ' + maxExamples + ' listings at once.')
  for (const [index, block] of blocks.entries()) {
    const fail = (reason: string) => {
      errors.push('Listing ' + (index + 1) + ' · ' + reason)
    }
    const lines = block.split('\n').map((s) => s.trim())
    const notes = lines.filter((l) => /^(?:Note:|Price:|~price\b|~b\/o\b)/i.test(l))
    const tagged = lines.filter((l) => /^League:/i.test(l))
    if (tagged.some((l) => l.slice(7).trim() !== league)) {
      fail('Different league.')
      continue
    }
    if (notes.length !== 1) {
      fail('Include one price, e.g. Price: 12 ex.')
      continue
    }
    const asking = parseAsk(notes[0].replace(/^Price:\s*/i, ''))
    if (!asking) {
      fail('Use a positive price with a currency.')
      continue
    }
    const variant = declaredVariant(block)
    if (variant === null) {
      fail('Include a single, non-empty variant label.')
      continue
    }
    const body = lines
      .filter((l) => !notes.includes(l) && !tagged.includes(l) && !/^Variant:/i.test(l))
      .join('\n')
    if (lines.filter((l) => /^Rarity:/i.test(l)).length !== 1) {
      fail('Paste one complete item description.')
      continue
    }
    if (specialEdition(body)) {
      fail('Foil and relic items need a separate search.')
      continue
    }
    const item = parsePoe2Clipboard(body)
    if (item?.kind !== 'equipment' || !item.baseType) {
      fail('Expected an English equipment description.')
      continue
    }
    listings.push({
      id: 'paste-' + at + '-' + index,
      at,
      league,
      variant,
      item: { ...item, raw: '' },
      asking
    })
  }
  return { listings, errors }
}
