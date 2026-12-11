// Recognise Maxroll Path of Exile 2 build guide and planner URLs. Pure: shared by main and renderers.

export type ParsedMaxrollUrl =
  | { kind: 'guide'; slug: string }
  /** `variant` is the 0-based index parsed from a 1-based `#N` hash. */
  | { kind: 'planner'; id: string; variant?: number }
  | { kind: 'other'; url: string }

const SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9_-]*$/
const PLANNER_ID_RE = /^[A-Za-z0-9]+$/
const VARIANT_HASH_RE = /^#([1-9]\d*)$/

/**
 * Parse a Maxroll Path of Exile 2 URL.
 * Returns `null` for D4 URLs, PoE 1 URLs, non-maxroll URLs, non-HTTP(S) schemes, or invalid URLs.
 */
export function parseMaxrollPoe2Url(raw: string): ParsedMaxrollUrl | null {
  const trimmed = raw.trim()
  if (!trimmed) return null

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null

  const host = parsed.hostname.toLowerCase()
  if (host !== 'maxroll.gg' && host !== 'www.maxroll.gg') return null

  const parts = parsed.pathname.split('/').filter(Boolean)
  if (parts.length === 0 || parts[0].toLowerCase() !== 'poe2') return null

  if (parts.length === 3 && parts[1] === 'build-guides' && SLUG_RE.test(parts[2])) {
    return { kind: 'guide', slug: parts[2] }
  }

  if (parts.length === 3 && parts[1] === 'planner' && PLANNER_ID_RE.test(parts[2])) {
    const id = parts[2]
    const hashMatch = VARIANT_HASH_RE.exec(parsed.hash)
    if (hashMatch) {
      return { kind: 'planner', id, variant: Number(hashMatch[1]) - 1 }
    }
    return { kind: 'planner', id }
  }

  return { kind: 'other', url: parsed.toString() }
}
