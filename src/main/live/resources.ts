/** Construct a snapshot only when someone needs it. Send one final update
 * to the dock on hide so the native browser and page timers can settle. */
interface Recipients {
  codex: boolean
  hud: boolean
  companion: boolean
  bubble: boolean
}
export function deliveries(visible: Recipients, dockWasOpen: boolean, hasCommand: boolean) {
  const codex = visible.codex || dockWasOpen || hasCommand
  if (!codex && !visible.hud && !visible.companion && !visible.bubble) return
  return { ...visible, codex }
}

interface Overlay {
  readonly visible: boolean
  win: { isDestroyed(): boolean; destroy(): void }
  unhook(): void
}

/** Keep quick follow-up actions on the same renderer. A view can be
 * reconstructed from the main process after five minutes without use. */
export class IdleWindow<T extends Overlay> {
  private value?: T
  private timer?: NodeJS.Timeout
  private prepared = false
  constructor(private readonly create: () => T, private readonly idleMs = 300_000) {}

  get current() {
    return this.value && !this.value.win.isDestroyed() ? this.value : undefined
  }

  prepare(needed: boolean) {
    this.prepared = needed
    if (needed) this.open()
    else this.rest()
  }

  open(): T {
    this.cancel()
    return this.current ?? (this.value = this.create())
  }

  rest() {
    const value = this.current
    if (this.prepared || !value || this.timer) return
    this.timer = setTimeout(() => {
      this.timer = undefined
      if (value !== this.current || value.visible) return
      this.value = undefined
      value.unhook()
      value.win.destroy()
    }, this.idleMs)
    this.timer.unref?.()
  }

  private cancel() {
    if (this.timer) clearTimeout(this.timer)
    this.timer = undefined
  }

  stop() {
    this.cancel()
    this.current?.unhook()
  }
}

/** Tree snapshots include every node. Drop just the least recently used
 * snapshot instead of throwing away the current route during a level-up. */
export class HotCache<T> {
  private readonly entries = new Map<string, T>()
  constructor(private readonly limit: number) {}
  get(key: string) {
    const value = this.entries.get(key)
    if (value !== undefined) this.set(key, value)
    return value
  }
  set(key: string, value: T) {
    this.entries.delete(key)
    this.entries.set(key, value)
    if (this.entries.size > this.limit) {
      const oldest = this.entries.keys().next()
      if (!oldest.done) this.entries.delete(oldest.value)
    }
  }
  has(key: string) { return this.entries.has(key) }
  clear() { this.entries.clear() }
}
