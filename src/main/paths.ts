import { app } from 'electron'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Root data folder. Tests and harnesses may point it elsewhere via POE2G_DATA_DIR. */
export function dataDir(): string {
  const dir = process.env.POE2G_DATA_DIR || app.getPath('userData')
  mkdirSync(dir, { recursive: true })
  return dir
}

export function dataPath(...parts: string[]): string {
  return join(dataDir(), ...parts)
}

export function ensureDir(...parts: string[]): string {
  const p = join(dataDir(), ...parts)
  mkdirSync(p, { recursive: true })
  return p
}

export const isTest = (): boolean => process.env.POE2G_TEST === '1'
export const isShots = (): boolean => process.env.POE2G_SHOTS === '1'

/** Folder of the bundled main script (out/main). ESM has no __dirname. */
export const mainDir: string = dirname(fileURLToPath(import.meta.url))
