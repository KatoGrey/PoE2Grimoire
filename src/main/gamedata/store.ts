// Local disk cache for Maxroll Path of Exile 2 game data files.
// Pure Node (node:fs + node:path) with injected cacheDir so tests use temp directories safely.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Poe2GameDataKind } from '@shared/poe2-types'
import { createGameDataLookup, type GameDataLookup } from './lookup'

export const BASE_GAME_VERSION = 405
export const GAME_DATA_FILES: Record<Poe2GameDataKind, string> = {
  data: 'data.min.json',
  tree: `tree${BASE_GAME_VERSION}.json`,
  endgame: 'endgame.json',
  gemAcquisition: 'gemAcquisition.min.json',
  tradeStats: 'trade_stats.json',
  uniques: 'uniques.json'
}

export const GAME_DATA_KINDS: readonly Poe2GameDataKind[] = [
  'data',
  'tree',
  'endgame',
  'gemAcquisition',
  'tradeStats',
  'uniques'
]

function isJsonContainer(value: unknown): value is Record<string, unknown> | unknown[] {
  return typeof value === 'object' && value !== null
}

function dictionaryVersion(data: unknown): number {
  const version = (data as { defaultVersion?: unknown } | null)?.defaultVersion
  if (typeof version !== 'number' && typeof version !== 'string') return 0
  const parsed = Number(version)
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 0
}

export class GameDataStore {
  private readonly cacheDir: string
  private readonly bundle: Partial<Record<Poe2GameDataKind, unknown>> = {}
  private cachedLookup: GameDataLookup | null = null

  constructor(cacheDir: string) {
    this.cacheDir = cacheDir
  }

  private filePath(kind: Poe2GameDataKind): string {
    return join(this.cacheDir, GAME_DATA_FILES[kind])
  }

  /** Load all valid cached PoE 2 game data files from disk. Missing or corrupt files are skipped cleanly. */
  load(): void {
    let changed = false
    for (const kind of GAME_DATA_KINDS) {
      const path = this.filePath(kind)
      if (!existsSync(path)) continue
      try {
        const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'))
        if (isJsonContainer(parsed)) {
          this.bundle[kind] = parsed
          changed = true
        }
      } catch {
        // Ignore corrupt/truncated cache files; other kinds still load normally.
      }
    }
    if (changed) this.cachedLookup = null
  }

  /** Persist a captured or imported game data file atomically to disk and refresh the lookup index. */
  ingest(kind: Poe2GameDataKind, data: unknown): boolean {
    let parsed = data
    if (typeof data === 'string') {
      try {
        parsed = JSON.parse(data)
      } catch {
        return false
      }
    }
    if (!isJsonContainer(parsed)) return false
    // The preview planner and the CDN can still serve a pre-Duelist dictionary.
    if (kind === 'data' && dictionaryVersion(parsed) < dictionaryVersion(this.bundle.data)) return false

    mkdirSync(this.cacheDir, { recursive: true })
    const dest = this.filePath(kind)
    const tmp = `${dest}.tmp`
    writeFileSync(tmp, JSON.stringify(parsed), 'utf8')
    renameSync(tmp, dest)

    this.bundle[kind] = parsed
    this.cachedLookup = null
    return true
  }

  get(kind: Poe2GameDataKind): unknown | undefined {
    return this.bundle[kind]
  }

  // Older releases stored tree404 under the tree405 filename when a preview
  // planner opened. Keep that data usable offline until the player refreshes.
  hasLegacyGameData(): boolean {
    const version = dictionaryVersion(this.bundle.data)
    if (version && version < BASE_GAME_VERSION) return true
    const tree = this.bundle.tree as { passive_skills?: { AscendancyDuelist2Notable5?: { name?: unknown } } } | undefined
    const name = tree?.passive_skills?.AscendancyDuelist2Notable5?.name
    return typeof name === 'string' && name.startsWith('[DNT-UNUSED]')
  }

  status(): Record<Poe2GameDataKind, boolean> {
    return {
      data: this.bundle.data !== undefined,
      tree: this.bundle.tree !== undefined,
      endgame: this.bundle.endgame !== undefined,
      gemAcquisition: this.bundle.gemAcquisition !== undefined,
      tradeStats: this.bundle.tradeStats !== undefined,
      uniques: this.bundle.uniques !== undefined
    }
  }

  lookup(): GameDataLookup {
    if (!this.cachedLookup) {
      this.cachedLookup = createGameDataLookup(this.bundle)
    }
    return this.cachedLookup
  }
}
