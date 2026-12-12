import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'
import type { Point, TextLine } from './hover'

// Never queue frames. Moving the pointer invalidates a pending result.
export class HoverReader {
  private child?: ChildProcessWithoutNullStreams
  private interval?: NodeJS.Timeout
  private anchor?: Point
  private since = 0
  private readAt = 0
  private pending?: { point: Point; at: number }
  constructor(
    private path: string,
    private delay: number,
    private cursor: () => Point | undefined,
    private hide: () => void,
    private accept: (p: Point, lines: TextLine[]) => void,
    private status: (text: string) => void
  ) {}

  start() {
    this.status('Waiting for game')
    this.interval = setInterval(() => this.poll(), 85)
  }
  private poll() {
    const p = this.cursor(),
      now = Date.now()
    if (!p || !this.anchor || Math.hypot(p.x - this.anchor.x, p.y - this.anchor.y) > 7) {
      if (this.anchor) this.hide()
      this.anchor = p
      this.since = now
      this.readAt = 0
      if (!p) return
    }
    if (this.pending && now - this.pending.at > 6000) {
      this.stop()
      this.status('Reader timed out')
      return
    }
    if (!this.anchor || this.pending || now - this.since < this.delay || now - this.readAt < 2100) return
    if (!this.child) {
      const child = spawn(this.path, [], { windowsHide: true })
      this.child = child
      const fail = () => {
        if (this.child !== child) return
        this.stop()
        this.status('Reader unavailable · check English OCR')
      }
      child.on('error', fail)
      child.on('exit', fail)
      child.stdin.on('error', fail)
      child.stderr.resume()
      createInterface({ input: child.stdout }).on('line', (raw) => {
        if (this.child !== child) return
        const request = this.pending
        this.pending = undefined
        const latest = this.cursor()
        if (
          !latest ||
          !request ||
          request.point !== this.anchor ||
          Math.hypot(latest.x - request.point.x, latest.y - request.point.y) > 7
        )
          return
        let lines: TextLine[]
        try {
          lines = JSON.parse(raw)
        } catch {
          return
        }
        if (Array.isArray(lines)) this.accept(request.point, lines)
      })
      this.status('Ready')
    }
    this.pending = { point: this.anchor, at: now }
    this.readAt = now
    this.child.stdin.write('read\n')
  }
  stop() {
    clearInterval(this.interval)
    this.child?.kill()
    this.child = undefined
    this.pending = undefined
    this.hide()
  }
}
