// Read-only user32/kernel32 window & clipboard-sequence queries via koffi, plus SetForegroundWindow
// to hand focus back to Path of Exile 2 and GetAsyncKeyState for passive key/peek edge reads.
// Never reads game memory, never injects DLLs into PoE 2, never sends synthetic input.
//
// koffi is loaded lazily inside createWin32() so unit tests never load the native module.

import { createRequire } from 'node:module'
import type * as KoffiModule from 'koffi'

/** Physical-pixel screen rectangle. */
export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

/** Window handles are pointer-sized integers; 0n means "no window". */
export interface Win32 {
  foregroundWindow(): bigint
  /** Process id that owns the window, 0 when the window is gone. */
  windowPid(hwnd: bigint): number
  /** FindWindowW("POEWindowClass", "Path of Exile 2"); 0n when PoE 2 is not running. */
  findGameWindow(): bigint
  /** Full path of the process image, null when the process is gone or not accessible. */
  processImage(pid: number): string | null
  windowRect(hwnd: bigint): Rect | null
  /** Optional GeForce NOW support. Read only the verified stream client’s own caption. */
  windowTitle?(hwnd: bigint): string | null
  /** Visible client area in physical desktop coordinates, excluding the window frame. */
  clientRect?(hwnd: bigint): Rect | null
  setForeground(hwnd: bigint): boolean
  isIconic(hwnd: bigint): boolean
  /** Is this virtual key (or mouse button) held down right now? */
  keyDown(vk: number): boolean
  /** Current Windows clipboard sequence number (GetClipboardSequenceNumber). */
  clipboardSequenceNumber(): number
  /** Synchronously read CF_UNICODETEXT from the Windows clipboard (throws on busy contention). */
  readClipboardText(): string
}

export const GAME_WINDOW_CLASS = 'POEWindowClass'
export const GAME_WINDOW_TITLE = 'Path of Exile 2'

export const GAME_EXES = [
  'PathOfExileSteam.exe',
  'PathOfExile.exe',
  'PathOfExile_x64.exe'
] as const

export const EE2_EXES = [
  'Exiled Exchange 2.exe',
  'exiled-exchange-2.exe'
] as const

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
const MAX_PATH_CHARS = 1024
const CF_UNICODETEXT = 13
const MAX_CLIPBOARD_UTF16_UNITS = 262_144
/** Process image names are cached briefly: pids can be reused, but not within seconds. */
const IMAGE_TTL_MS = 5000
const IMAGE_CACHE_MAX = 64

let cached: Win32 | null = null

/** Real Win32 bindings (Windows only). Safe to call repeatedly; bindings are created once. */
export function createWin32(): Win32 {
  if (cached) return cached
  if (process.platform !== 'win32') {
    throw new Error('PoE2Grimoire window tracking requires Windows.')
  }

  const koffi = createRequire(import.meta.url)('koffi') as typeof KoffiModule
  const user32 = koffi.load('user32.dll')
  const kernel32 = koffi.load('kernel32.dll')

  const RECT = koffi.struct({
    left: 'int32_t',
    top: 'int32_t',
    right: 'int32_t',
    bottom: 'int32_t'
  })

  const GetForegroundWindow = user32.func('__stdcall', 'GetForegroundWindow', 'uintptr_t', [])
  const GetWindowThreadProcessId = user32.func('__stdcall', 'GetWindowThreadProcessId', 'uint32_t', [
    'uintptr_t',
    koffi.out(koffi.pointer('uint32_t'))
  ])
  const FindWindowW = user32.func('__stdcall', 'FindWindowW', 'uintptr_t', ['str16', 'str16'])
  const GetWindowRect = user32.func('__stdcall', 'GetWindowRect', 'int', [
    'uintptr_t',
    koffi.out(koffi.pointer(RECT))
  ])
  const POINT = koffi.struct({ x: 'int32_t', y: 'int32_t' })
  const GetClientRect = user32.func('__stdcall', 'GetClientRect', 'int', [
    'uintptr_t',
    koffi.out(koffi.pointer(RECT))
  ])
  const ClientToScreen = user32.func('__stdcall', 'ClientToScreen', 'int', [
    'uintptr_t',
    koffi.inout(koffi.pointer(POINT))
  ])
  const IsWindowVisible = user32.func('__stdcall', 'IsWindowVisible', 'int', ['uintptr_t'])
  const GetWindowTextW = user32.func('__stdcall', 'GetWindowTextW', 'int', ['uintptr_t', 'void *', 'int'])
  const IsIconic = user32.func('__stdcall', 'IsIconic', 'int', ['uintptr_t'])
  const SetForegroundWindow = user32.func('__stdcall', 'SetForegroundWindow', 'int', ['uintptr_t'])
  // Returns a SHORT: the high bit (0x8000) is set while the key is currently down.
  const GetAsyncKeyState = user32.func('__stdcall', 'GetAsyncKeyState', 'int16_t', ['int'])
  const GetClipboardSequenceNumber = user32.func('__stdcall', 'GetClipboardSequenceNumber', 'uint32_t', [])
  const IsClipboardFormatAvailable = user32.func('__stdcall', 'IsClipboardFormatAvailable', 'int', ['uint32_t'])
  const OpenClipboard = user32.func('__stdcall', 'OpenClipboard', 'int', ['uintptr_t'])
  const GetClipboardData = user32.func('__stdcall', 'GetClipboardData', 'uintptr_t', ['uint32_t'])
  const CloseClipboard = user32.func('__stdcall', 'CloseClipboard', 'int', [])

  const OpenProcess = kernel32.func('__stdcall', 'OpenProcess', 'uintptr_t', ['uint32_t', 'int', 'uint32_t'])
  const QueryFullProcessImageNameW = kernel32.func('__stdcall', 'QueryFullProcessImageNameW', 'int', [
    'uintptr_t',
    'uint32_t',
    'void *',
    koffi.inout(koffi.pointer('uint32_t'))
  ])
  const CloseHandle = kernel32.func('__stdcall', 'CloseHandle', 'int', ['uintptr_t'])
  const GlobalLock = kernel32.func('__stdcall', 'GlobalLock', 'void *', ['uintptr_t'])
  const GlobalSize = kernel32.func('__stdcall', 'GlobalSize', 'size_t', ['uintptr_t'])
  const GlobalUnlock = kernel32.func('__stdcall', 'GlobalUnlock', 'int', ['uintptr_t'])

  const toBig = (v: unknown): bigint => (typeof v === 'bigint' ? v : BigInt((v as number) || 0))
  const images = new Map<number, { image: string | null; at: number }>()

  function queryImage(pid: number): string | null {
    const handle = toBig(OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid))
    if (handle === 0n) return null
    try {
      const buf = Buffer.alloc(MAX_PATH_CHARS * 2)
      const size = [MAX_PATH_CHARS]
      if (!QueryFullProcessImageNameW(handle, 0, buf, size)) return null
      return buf.toString('utf16le', 0, size[0] * 2)
    } finally {
      CloseHandle(handle)
    }
  }

  cached = {
    foregroundWindow: () => toBig(GetForegroundWindow()),

    windowPid(hwnd) {
      if (hwnd === 0n) return 0
      const pid = [0]
      if (!GetWindowThreadProcessId(hwnd, pid)) return 0
      return pid[0] >>> 0
    },

    findGameWindow: () => toBig(FindWindowW(GAME_WINDOW_CLASS, GAME_WINDOW_TITLE)),

    processImage(pid) {
      if (!pid) return null
      const now = Date.now()
      const hit = images.get(pid)
      if (hit && now - hit.at < IMAGE_TTL_MS) return hit.image
      const image = queryImage(pid)
      if (image === null) {
        images.delete(pid)
        return null
      }
      images.delete(pid)
      images.set(pid, { image, at: now })
      if (images.size > IMAGE_CACHE_MAX) {
        const oldest = images.keys().next().value
        if (oldest !== undefined) images.delete(oldest)
      }
      return image
    },

    windowRect(hwnd) {
      if (hwnd === 0n) return null
      const r = { left: 0, top: 0, right: 0, bottom: 0 }
      if (!GetWindowRect(hwnd, r)) return null
      return { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top }
    },

    windowTitle(hwnd) {
      if (hwnd === 0n) return null
      const capacity = 256
      const title = Buffer.alloc(capacity * 2)
      const len = GetWindowTextW(hwnd, title, capacity) as number
      if (len <= 0 || len >= capacity - 1) return null // Ignore missing or truncated captions.
      return title.toString('utf16le', 0, len * 2)
    },

    clientRect(hwnd) {
      if (hwnd === 0n || !IsWindowVisible(hwnd)) return null
      const r = { left: 0, top: 0, right: 0, bottom: 0 }
      const origin = { x: 0, y: 0 }
      if (!GetClientRect(hwnd, r) || !ClientToScreen(hwnd, origin)) return null
      return { ...origin, width: r.right - r.left, height: r.bottom - r.top }
    },

    setForeground: (hwnd) => hwnd !== 0n && SetForegroundWindow(hwnd) !== 0,

    isIconic: (hwnd) => hwnd !== 0n && IsIconic(hwnd) !== 0,

    keyDown: (vk) => ((GetAsyncKeyState(vk) as number) & 0x8000) !== 0,

    clipboardSequenceNumber: () => ((GetClipboardSequenceNumber() as number) >>> 0),

    readClipboardText(): string {
      if (!IsClipboardFormatAvailable(CF_UNICODETEXT)) return ''
      if (!OpenClipboard(0)) {
        throw new Error('OpenClipboard busy')
      }
      try {
        const hMem = toBig(GetClipboardData(CF_UNICODETEXT))
        if (hMem === 0n) return ''
        const byteSize = Number(GlobalSize(hMem))
        if (!Number.isFinite(byteSize) || byteSize < 2) return ''
        const ptr = GlobalLock(hMem)
        if (!ptr) return ''
        try {
          const units = Math.min(Math.floor(byteSize / 2), MAX_CLIPBOARD_UTF16_UNITS)
          if (units <= 0) return ''
          const arr = koffi.decode(ptr, 'uint16_t', units) as Uint16Array
          const nul = arr.indexOf(0)
          const charLen = nul >= 0 ? nul : arr.length
          if (charLen <= 0) return ''
          const buf = Buffer.from(arr.buffer, arr.byteOffset, charLen * 2)
          return buf.toString('utf16le')
        } finally {
          GlobalUnlock(hMem)
        }
      } finally {
        CloseClipboard()
      }
    }
  }

  return cached
}
