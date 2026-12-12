import { hotkeyToVks, type ClipboardPort } from './clipboard-watch'

// Windows sequence numbers are metadata. Only allow one content read per copy or price-check key edge.
export function manualCopies(port: ClipboardPort, hotkeys: () => string[], now = Date.now): ClipboardPort {
  let last: number | undefined,
    previous = false,
    expires = 0,
    permitted = false
  let priorKeys: string[] | undefined
  let price: number[][] = []
  let retrySeq: number | undefined
  return {
    ...port,
    isTargetActive: () => {
      if (port.isTargetActive()) return true
      last = undefined
      expires = 0
      permitted = false
      previous = false
      retrySeq = undefined
      return false
    },
    sequenceNumber: () => {
      const keys = hotkeys()
      if (keys !== priorKeys) {
        priorKeys = keys
        price = keys.map(hotkeyToVks).filter((c) => c.length > 0)
      }
      const down = (port.keyDown(0x11) && port.keyDown(0x43)) || price.some((c) => c.every((k) => port.keyDown(k)))
      const seq = port.sequenceNumber()
      const at = now()
      if (last !== undefined && down && !previous) {
        expires = at + 600
        retrySeq = undefined
      }
      previous = down
      permitted = last !== undefined && (retrySeq === undefined ? seq !== last : seq === retrySeq) && expires > at
      last = seq
      return seq
    },
    readText: () => {
      if (!permitted) return ''
      permitted = false
      retrySeq = undefined
      try {
        const content = port.readText()
        expires = 0
        return content
      } catch (err) {
        if (err instanceof Error && err.message === 'OpenClipboard busy') retrySeq = last
        else expires = 0
        throw err
      }
    }
  }
}
