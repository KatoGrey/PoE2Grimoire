/**
 * Non-activating overlay clicks via native Win32 subclassing (resources/live/noactivate64.dll).
 *
 * Electron's setFocusable(false) adds WS_EX_NOACTIVATE, which causes Chromium to answer
 * WM_MOUSEACTIVATE with MA_NOACTIVATEANDEAT and swallow the click. Subclassing answers
 * MA_NOACTIVATE instead so HudWindow, CompanionWindow, and BubbleWindow accept clicks (e.g.
 * gem checkboxes, Equip to My Gear, Dismiss) without stealing keyboard focus or audio from
 * Path of Exile 2.
 *
 * koffi is loaded lazily so unit tests and non-Windows hosts never touch native binaries.
 */
import { createRequire } from 'node:module'
import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type * as KoffiModule from 'koffi'

const WM_MOUSEACTIVATE = 0x21
const MA_NOACTIVATE = 3
const GWLP_WNDPROC = -4

export interface NoActivateHook {
  /** Which hook this window received: native DLL subclass, or JS fallback. */
  readonly kind: 'native' | 'js'
  /** Remove the subclass / restore the original window procedure before closing. */
  restore(): void
}

export interface NoActivateOptions {
  /** True: always answer MA_NOACTIVATE (HUD, Companion, Bubble). False: only while WS_EX_NOACTIVATE is set. */
  always: boolean
  /** JS fallback only: whether the window is currently passive. */
  passive: () => boolean
}

const loadKoffi = (): typeof KoffiModule =>
  createRequire(import.meta.url)('koffi') as typeof KoffiModule

/** Locate resources/live/noactivate64.dll in packaged resources or repo dev layout. */
export function noActivateDllPath(): string {
  const packaged = join(process.resourcesPath ?? '', 'live', 'noactivate64.dll')
  if (process.resourcesPath && existsSync(packaged)) return packaged
  return join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'resources', 'live', 'noactivate64.dll')
}

interface NativeExports {
  install: (hwnd: bigint, mode: number) => number
  remove: (hwnd: bigint) => number
}

let native: NativeExports | null | undefined

function loadNative(): NativeExports | null {
  if (native !== undefined) return native
  native = null
  try {
    const dllPath = noActivateDllPath()
    if (!existsSync(dllPath)) {
      console.warn('[no-activate] native DLL not found:', dllPath)
      return null
    }
    const lib = loadKoffi().load(dllPath)
    // Exported C symbol names compiled into resources/live/noactivate64.dll.
    native = {
      install: lib.func('d4g_noactivate_install', 'int', ['uintptr_t', 'int']) as NativeExports['install'],
      remove: lib.func('d4g_noactivate_remove', 'int', ['uintptr_t']) as NativeExports['remove']
    }
  } catch (err) {
    console.warn('[no-activate] native DLL unavailable:', (err as Error)?.message ?? err)
    native = null
  }
  return native
}

let activeKind: 'native' | 'js' | 'none' = 'none'

export function noActivateKind(): 'native' | 'js' | 'none' {
  return activeKind
}

const hwndOf = (handle: Buffer): bigint =>
  handle.length >= 8 ? handle.readBigUInt64LE(0) : BigInt(handle.readUInt32LE(0))

/** Install non-activating click delivery on a BrowserWindow's native HWND handle. */
export function deliverClicksWithoutActivating(
  handle: Buffer,
  opts: NoActivateOptions
): NoActivateHook | null {
  if (process.platform !== 'win32') return null
  const hwnd = hwndOf(handle)
  const n = loadNative()
  if (n) {
    try {
      if (n.install(hwnd, opts.always ? 1 : 2) === 1) {
        activeKind = 'native'
        let restored = false
        return {
          kind: 'native',
          restore() {
            if (restored) return
            restored = true
            try {
              n.remove(hwnd)
            } catch {
              /* window already destroyed */
            }
          }
        }
      }
      console.warn('[no-activate] native install failed; using JS fallback')
    } catch (err) {
      console.warn('[no-activate] native install threw; using JS fallback:', (err as Error)?.message ?? err)
    }
  }

  const hook = jsFallback(hwnd, opts.passive)
  if (hook) activeKind = 'js'
  return hook
}

/* JavaScript WndProc fallback when native DLL is absent ---------------------------------------- */

interface JsBindings {
  koffi: typeof KoffiModule
  proc: ReturnType<typeof KoffiModule.proto>
  setWndProc: (hwnd: bigint, index: number, value: unknown) => unknown
  callWndProc: (prev: unknown, hwnd: unknown, msg: number, wp: unknown, lp: unknown) => unknown
}

let jsBindings: JsBindings | null = null
const keptAlive: unknown[] = []

function loadJsBindings(): JsBindings {
  if (jsBindings) return jsBindings
  const koffi = loadKoffi()
  const user32 = koffi.load('user32.dll')
  const proc = koffi.proto('__stdcall', 'POE2G_WNDPROC', 'intptr_t', [
    'uintptr_t',
    'uint32_t',
    'uintptr_t',
    'intptr_t'
  ])
  const setWndProc = user32.func('__stdcall', 'SetWindowLongPtrW', 'intptr_t', [
    'uintptr_t',
    'int',
    'intptr_t'
  ])
  const callWndProc = user32.func('__stdcall', 'CallWindowProcW', 'intptr_t', [
    'intptr_t',
    'uintptr_t',
    'uint32_t',
    'uintptr_t',
    'intptr_t'
  ])
  jsBindings = { koffi, proc, setWndProc, callWndProc }
  return jsBindings
}

function jsFallback(hwnd: bigint, passive: () => boolean): NoActivateHook | null {
  try {
    const b = loadJsBindings()
    let prev: unknown = 0
    const cb = b.koffi.register((h: unknown, msg: number, wp: unknown, lp: unknown) => {
      if (msg === WM_MOUSEACTIVATE && passive()) return MA_NOACTIVATE
      return b.callWndProc(prev, h, msg, wp, lp)
    }, b.koffi.pointer(b.proc))
    keptAlive.push(cb)
    prev = b.setWndProc(hwnd, GWLP_WNDPROC, b.koffi.address(cb))
    if (!prev) return null
    let restored = false
    return {
      kind: 'js',
      restore() {
        if (restored) return
        restored = true
        try {
          b.setWndProc(hwnd, GWLP_WNDPROC, prev)
        } catch {
          /* window already destroyed */
        }
      }
    }
  } catch (err) {
    console.warn('[no-activate] fallback unavailable:', (err as Error)?.message ?? err)
    return null
  }
}
