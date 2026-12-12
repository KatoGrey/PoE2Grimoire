import { open, readFile, stat } from 'node:fs/promises'
import { basename, isAbsolute, join } from 'node:path'
import type { JourneySnapshot } from '@shared/journey'

const CHUNK = 256 * 1024
const empty = (status: JourneySnapshot['status']): JourneySnapshot => ({
  status,
  deaths: 0,
  visits: 0,
  zoneDeaths: 0,
  recent: []
})

function local(path: string): boolean {
  return isAbsolute(path) && !/^[\\/]{2}/.test(path)
}

async function locate(): Promise<string | undefined> {
  const paths = new Set<string>()
  for (const root of new Set([process.env['ProgramFiles(x86)'], process.env.ProgramFiles])) {
    if (!root) continue
    const steam = join(root, 'Steam')
    const libraries = [steam]
    const folders = await readFile(join(steam, 'steamapps', 'libraryfolders.vdf'), 'utf8').catch(() => '')
    for (const match of folders.matchAll(/"path"\s+"([^"]+)"/g)) {
      if (local(match[1])) libraries.push(match[1].replace(/\\\\/g, '\\'))
    }
    for (const library of libraries) paths.add(join(library, 'steamapps', 'common', 'Path of Exile 2'))
    paths.add(join(root, 'Grinding Gear Games', 'Path of Exile 2'))
    paths.add(join(root, 'Epic Games', 'PathOfExile2'))
  }
  for (const dir of paths) {
    const path = join(dir, 'logs', 'Client.txt')
    if ((await stat(path).catch(() => undefined))?.isFile()) return path
  }
}

interface Cursor {
  path?: string
  id?: string
  offset: number
  skip?: boolean
  pendingLevel?: number
}

/** Poll with one outstanding read. A retired cursor can never publish its results. */
export class JourneyTracker {
  private data = empty('off')
  private cursor?: Cursor
  private custom = ''
  private timer?: NodeJS.Timeout

  constructor(private readonly onChange: () => void) {}

  snapshot(): JourneySnapshot {
    return { ...this.data, recent: this.data.recent.map((v) => ({ ...v })) }
  }

  start(path = ''): void {
    path = path.trim()
    if (this.cursor && path === this.custom) return
    clearTimeout(this.timer)
    this.custom = path
    this.data = empty('loading')
    this.cursor = { path: path || undefined, offset: 0 }
    void this.poll(this.cursor)
  }

  stop(): void {
    if (!this.cursor) return
    clearTimeout(this.timer)
    this.cursor = undefined
    this.data = empty('off')
    this.onChange()
  }

  reset(): void {
    if (!this.cursor) return
    const { status, zone, areaLevel, level } = this.data
    this.data = { ...empty(status), zone, areaLevel, level, startedAt: Date.now() }
    this.onChange()
  }

  private async poll(cursor: Cursor): Promise<void> {
    const before = JSON.stringify(this.data)
    let delay = 800
    try {
      cursor.path ??= await locate()
      if (cursor !== this.cursor) return
      if (!cursor.path) this.data.status = 'missing'
      else if (!local(cursor.path) || basename(cursor.path).toLowerCase() !== 'client.txt')
        this.data.status = 'error'
      else {
        const file = await open(cursor.path, 'r')
        try {
          const info = await file.stat()
          if (cursor !== this.cursor) return
          if (!info.isFile()) throw new Error('Not a log')
          const id = info.dev + ':' + info.ino + ':' + info.birthtimeMs
          // Re-anchor after rotation or truncation. A restored file may contain old sessions.
          const history = id !== cursor.id || info.size < cursor.offset
          const start = history ? Math.max(0, info.size - CHUNK) : cursor.offset
          const size = Math.min(CHUNK, info.size - start)
          const buffer = Buffer.alloc(size)
          const bytes = size ? (await file.read(buffer, 0, size, start)).bytesRead : 0
          if (cursor !== this.cursor) return
          if (history) {
            cursor.pendingLevel = undefined
            cursor.skip = start > 0
            if (cursor.id) this.clearContext()
            cursor.id = id
          }
          // Leave incomplete UTF-8 and split lines on disk. Never retain a chat buffer.
          let offset = 0
          const data = buffer.subarray(0, bytes)
          for (let end = data.indexOf(10); end >= 0; end = data.indexOf(10, offset)) {
            if (!cursor.skip && end - offset < 512) {
              this.accept(data.toString('utf8', offset, end).trimEnd(), history, cursor)
            }
            cursor.skip = false
            offset = end + 1
          }
          if (offset === 0 && bytes === CHUNK) {
            cursor.skip = true
            offset = bytes
          }
          cursor.offset = start + offset
          if (cursor.offset < info.size && bytes === CHUNK) delay = 20
          this.data.status = 'watching'
        } finally {
          await file.close()
        }
      }
    } catch (err) {
      if (cursor !== this.cursor) return
      this.data.status = (err as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'error'
    }
    if (cursor !== this.cursor) return
    if (this.data.status !== 'watching') delay = 2500
    this.timer = setTimeout(() => void this.poll(cursor), delay)
    if (before !== JSON.stringify(this.data)) this.onChange()
  }

  private clearContext(): void {
    Object.assign(this.data, {
      zone: undefined,
      level: undefined,
      areaLevel: undefined,
      enteredAt: undefined,
      zoneDeaths: 0
    })
  }

  private accept(line: string, history: boolean, cursor: Cursor): void {
    const match = /^\d{4}\/\d\d\/\d\d \d\d:\d\d:\d\d \d+ [\da-fA-F]+ \[(DEBUG|INFO) Client \d+\] (.+)$/.exec(line)
    if (!match) return
    const body = match[2]
    if (match[1] === 'DEBUG') {
      const generation = /^Generating level (\d{1,3}) area "[\w-]+" with seed \d+$/.exec(body)
      if (generation) cursor.pendingLevel = Number(generation[1])
      return
    }
    if (body.startsWith('[STARTUP] ')) {
      cursor.pendingLevel = undefined
      this.clearContext()
      return
    }
    const state = this.data
    const now = Date.now()
    const zone =
      /^\[SCENE\] Set Source \[([^\[\]]+)\]$/.exec(body)?.[1] ?? /^: You have entered (.+)\.$/.exec(body)?.[1]
    if (zone) {
      if (
        !/^\p{L}[\p{L}\p{M}0-9 ’',:.-]{0,95}$/u.test(zone) ||
        /^(?:Act \d+|Character Selection|Login|Menu|Loading)$/i.test(zone)
      )
        return
      if (state.zone === zone && cursor.pendingLevel === undefined) return
      if (!history) {
        if (state.zone && state.enteredAt) {
          state.recent.unshift({
            zone: state.zone,
            areaLevel: state.areaLevel,
            durationMs: Math.max(0, now - state.enteredAt),
            deaths: state.zoneDeaths
          })
          state.recent = state.recent.slice(0, 12)
        }
        state.visits++
        state.enteredAt = now
        state.startedAt ??= now
      }
      state.zone = zone
      state.zoneDeaths = 0
      state.areaLevel = cursor.pendingLevel || undefined
      cursor.pendingLevel = undefined
      return
    }
    const level = /^: [\p{L}\p{M}\d_]+ \([^():]+\) is now level ([1-9]\d?|100)\.?$/u.exec(body)
    if (level) {
      state.level = Number(level[1])
      if (!history) state.startedAt ??= now
    } else if (!history && /^: [\p{L}\p{M}\d_]+ has been slain\.$/u.test(body)) {
      state.startedAt ??= now
      state.deaths++
      if (state.zone) state.zoneDeaths++
    }
  }
}
