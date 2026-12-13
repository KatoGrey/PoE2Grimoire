// Opt-in direct importer for Maxroll Path of Exile 2 build guides, planners, and game data.
// Accepts an injected fetchFn so unit tests never hit the network; zero Electron imports.

import type { Poe2GameDataKind } from '@shared/poe2-types'
import type { GuideDoc } from '@shared/types'
import { parseMaxrollPoe2Url } from '@shared/maxroll-url'
import { BASE_GAME_VERSION, GAME_DATA_FILES, GAME_DATA_KINDS } from '../gamedata/store'
import { attachPlannerToGuide, guideFromLoaderData, guideFromPlannerResponse } from './capture'

const GUIDE_PAGE = (slug: string) => `https://maxroll.gg/poe2/build-guides/${slug}`
const PLANNER_PAGE = (id: string) => `https://maxroll.gg/poe2/planner/${id}`
const PLANNER_API = (id: string) => `https://planners.maxroll.gg/profiles/poe2/${id}`
const GAME_DATA_BASE = 'https://assets-ng.maxroll.gg/poe2planner/game/'

const CONTEXT_MARKER = 'window.__remixContext = '

/** An import failure with a player-readable message. */
export class ImportError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'ImportError'
  }
}

/** Extract a balanced JSON object literal starting at `start` (respecting JSON strings/escapes). */
function sliceBalancedObject(source: string, start: number): string | null {
  if (source[start] !== '{') return null
  let depth = 0
  let inString = false
  let escaped = false
  for (let i = start; i < source.length; i++) {
    const ch = source[i]
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (ch === '\\') {
        escaped = true
      } else if (ch === '"') {
        inString = false
      }
      continue
    }
    if (ch === '"') {
      inString = true
    } else if (ch === '{') {
      depth++
    } else if (ch === '}') {
      depth--
      if (depth === 0) return source.slice(start, i + 1)
    }
  }
  return null
}

/** Extract the `window.__remixContext = {...};` object from a server-rendered Maxroll page, or null. */
export function extractRemixContext(html: string): unknown | null {
  const start = html.indexOf(CONTEXT_MARKER)
  if (start < 0) return null
  const from = start + CONTEXT_MARKER.length
  const end = html.indexOf('</script>', from)
  let raw = (end < 0 ? html.slice(from) : html.slice(from, end)).trim()
  if (raw.endsWith(';')) raw = raw.slice(0, -1).trim()

  try {
    return JSON.parse(raw)
  } catch {
    const objSlice = sliceBalancedObject(raw, 0)
    if (!objSlice) return null
    try {
      return JSON.parse(objSlice)
    } catch {
      return null
    }
  }
}

export class Importer {
  private readonly fetchFn: typeof fetch

  constructor(fetchFn: typeof fetch) {
    this.fetchFn = fetchFn
  }

  /** Import a Maxroll PoE 2 build guide or planner link. Throws ImportError on invalid URLs or fetch/parse failures. */
  async importUrl(url: string): Promise<GuideDoc> {
    const parsed = parseMaxrollPoe2Url(url)
    if (!parsed || parsed.kind === 'other') {
      throw new ImportError(
        "That isn't a Maxroll Path of Exile 2 build guide or planner link. Copy the link from a PoE 2 guide or planner on maxroll.gg."
      )
    }

    if (parsed.kind === 'guide') {
      const pageUrl = GUIDE_PAGE(parsed.slug)
      const html = await readText(await this.get(pageUrl, 'that guide'))
      let doc = guideFromLoaderData(extractRemixContext(html), pageUrl, Date.now())
      if (!doc) {
        throw new ImportError("Couldn't read the build on that Maxroll guide page. Maxroll may have changed its pages.")
      }

      if (doc.plannerId && !doc.profile) {
        try {
          const plannerBody = await readText(await this.get(PLANNER_API(doc.plannerId), 'the embedded planner'))
          doc = attachPlannerToGuide(doc, parseJson(plannerBody), Date.now())
        } catch {
          // Keep the captured guide even if the secondary planner endpoint is temporarily unavailable.
        }
      }

      return { ...doc, source: 'import' }
    }

    const body = await readText(await this.get(PLANNER_API(parsed.id), 'that build'))
    const plannerUrl = PLANNER_PAGE(parsed.id) + (parsed.variant !== undefined ? `#${parsed.variant + 1}` : '')
    const doc = guideFromPlannerResponse(parseJson(body), plannerUrl, Date.now())
    if (!doc) {
      throw new ImportError("Couldn't read that Maxroll PoE 2 build. Maxroll may have changed its planner.")
    }
    return { ...doc, source: 'import' }
  }

  /** Download Maxroll's PoE 2 game data files. Succeeds with partial results if optional files are unavailable. */
  async fetchGameData(): Promise<Partial<Record<Poe2GameDataKind, unknown>> & { version: string }> {
    const stamp = Date.now()
    const settled = await Promise.allSettled(
      GAME_DATA_KINDS.map(async (kind) => {
        const url = `${GAME_DATA_BASE}${GAME_DATA_FILES[kind]}`
        // Maxroll's CDN caches bare and fixed ?v=405 URLs with max-age=31536000;
        // a per-refresh timestamp fetches the current origin dictionary matching live sprite sheets.
        const json =
          kind === 'data'
            ? await this.getGameFile(`${url}?v=${BASE_GAME_VERSION}&t=${stamp}`)
                .catch(() => this.getGameFile(`${url}?v=${BASE_GAME_VERSION}`))
                .catch(() => this.getGameFile(url))
            : await this.getGameFile(`${url}?t=${stamp}`).catch(() => this.getGameFile(url))
        return [kind, json] as const
      })
    )

    const result: Partial<Record<Poe2GameDataKind, unknown>> = {}
    let loadedCount = 0
    let firstError: unknown

    for (const entry of settled) {
      if (entry.status === 'fulfilled') {
        const [kind, json] = entry.value
        result[kind] = json
        loadedCount++
      } else if (firstError === undefined) {
        firstError = entry.reason
      }
    }

    if (loadedCount === 0) {
      if (firstError instanceof ImportError) throw firstError
      throw new ImportError("Couldn't fetch Maxroll's PoE 2 game data. Check your connection and try again.", {
        cause: firstError
      })
    }

    const dataObj = isRecord(result.data) ? result.data : undefined
    const treeObj = isRecord(result.tree) ? result.tree : undefined
    const version =
      (typeof dataObj?.version === 'string' && dataObj.version) ||
      (typeof dataObj?.patch === 'string' && dataObj.patch) ||
      (typeof treeObj?.version === 'string' && treeObj.version) ||
      'unknown'

    return { ...result, version }
  }

  private async getGameFile(url: string): Promise<unknown> {
    const json = parseJson(await readText(await this.get(url, 'the game data')))
    if (!isJsonContainer(json)) {
      throw new ImportError("Couldn't read Maxroll's game data. Try again later.")
    }
    return json
  }

  private async get(url: string, what: string): Promise<Response> {
    let res: Response
    try {
      const fetchFn = this.fetchFn
      res = await fetchFn(url)
    } catch (err) {
      throw new ImportError("Couldn't reach Maxroll. Check your connection and try again.", { cause: err })
    }
    if (!res.ok) {
      throw new ImportError(`Maxroll didn't return ${what} (HTTP ${res.status}).`)
    }
    return res
  }
}

async function readText(res: Response): Promise<string> {
  try {
    return await res.text()
  } catch (err) {
    throw new ImportError("Maxroll's reply was cut off. Check your connection and try again.", { cause: err })
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function isJsonContainer(v: unknown): v is Record<string, unknown> | unknown[] {
  return typeof v === 'object' && v !== null
}
