/*
 * noactivate64.dll: clicks that don't activate the overlay windows, answered natively.
 *
 * Electron's setFocusable(false) gives a window WS_EX_NOACTIVATE, but Chromium then answers
 * WM_MOUSEACTIVATE with MA_NOACTIVATEANDEAT and Windows throws the click away. This subclass answers
 * MA_NOACTIVATE instead: the click is delivered and the window still isn't activated, so the game
 * keeps the foreground (and its sound). Every other message goes to Chromium untouched.
 *
 * It replaces a koffi (JavaScript) window procedure that ran for every message of every overlay
 * window; re-entrant messages through it crashed the main process inside napi_get_value_int64.
 * Here no JavaScript runs on the message path at all: the app calls d4g_noactivate_install once per
 * window and d4g_noactivate_remove before the window goes away.
 *
 * mode 1: always answer MA_NOACTIVATE (HUD, card stack: never focusable).
 * mode 2: only while the window has WS_EX_NOACTIVATE (the panel: focusable while the player types).
 *
 * Must be called on the window's thread (Electron's main thread owns every BrowserWindow).
 */
#include <windows.h>
#include <commctrl.h>

#define D4G_SUBCLASS_ID 0xD46A

static LRESULT CALLBACK subclass_proc(HWND hwnd, UINT msg, WPARAM wp, LPARAM lp, UINT_PTR id, DWORD_PTR mode) {
  if (msg == WM_MOUSEACTIVATE) {
    if (mode == 1 || (GetWindowLongPtrW(hwnd, GWL_EXSTYLE) & WS_EX_NOACTIVATE)) return MA_NOACTIVATE;
  } else if (msg == WM_NCDESTROY) {
    RemoveWindowSubclass(hwnd, subclass_proc, id);
  }
  return DefSubclassProc(hwnd, msg, wp, lp);
}

/* 1 when installed (or the mode was updated), 0 on failure. */
__declspec(dllexport) int d4g_noactivate_install(HWND hwnd, int mode) {
  if (!IsWindow(hwnd) || (mode != 1 && mode != 2)) return 0;
  return SetWindowSubclass(hwnd, subclass_proc, D4G_SUBCLASS_ID, (DWORD_PTR)mode) ? 1 : 0;
}

/* 1 when removed, 0 when it wasn't installed (or the window is gone). */
__declspec(dllexport) int d4g_noactivate_remove(HWND hwnd) {
  if (!IsWindow(hwnd)) return 0;
  return RemoveWindowSubclass(hwnd, subclass_proc, D4G_SUBCLASS_ID) ? 1 : 0;
}

BOOL WINAPI DllMain(HINSTANCE instance, DWORD reason, LPVOID reserved) {
  (void)instance;
  (void)reason;
  (void)reserved;
  return TRUE;
}
