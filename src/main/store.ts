import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

/** Reads JSON, returning `fallback` when the file is missing or unreadable (corrupt files are moved aside). */
export function readJson<T>(file: string, fallback: T): T {
  if (!existsSync(file)) return fallback
  try {
    return JSON.parse(readFileSync(file, 'utf8')) as T
  } catch {
    try {
      renameSync(file, `${file}.corrupt-${Date.now()}`)
    } catch {
      /* ignore */
    }
    return fallback
  }
}

/** Atomic write: temp file then rename, so a crash never leaves a half-written JSON file. */
export function writeJson(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true })
  const tmp = `${file}.tmp`
  writeFileSync(tmp, JSON.stringify(value), 'utf8')
  renameSync(tmp, file)
}

/** A JSON-backed value with debounced atomic saves and transient lock retries. */
export class JsonStore<T> {
  private timer: NodeJS.Timeout | null = null
  value: T

  constructor(
    private readonly file: string,
    fallback: T,
    private readonly delayMs = 400
  ) {
    this.value = readJson(file, fallback)
  }

  set(next: T): void {
    this.value = next
    this.scheduleSave()
  }

  update(fn: (v: T) => T): T {
    this.set(fn(this.value))
    return this.value
  }

  scheduleSave(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => this.flush(), this.delayMs)
  }

  /** Writes immediately. Retries briefly if Windows/antivirus holds a transient lock on the file. */
  flush(attempt = 0): void {
    if (this.timer) {
      clearTimeout(this.timer)
      this.timer = null
    }
    try {
      writeJson(this.file, this.value)
    } catch (err) {
      if (attempt < 5) {
        this.timer = setTimeout(() => this.flush(attempt + 1), 200 * (attempt + 1))
      } else {
        console.warn('[store] could not save', this.file, err)
      }
    }
  }
}
