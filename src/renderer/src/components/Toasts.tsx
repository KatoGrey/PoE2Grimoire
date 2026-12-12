import { useEffect, useRef, useState } from 'react'
import type { InvokeName, Toast, ToastAction } from '@shared/ipc'
import { poe2 } from '@r/lib/bridge'

export function Toasts() {
  const [items, setItems] = useState<Toast[]>([])
  const timers = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())

  const dismiss = (id: string): void => {
    const existing = timers.current.get(id)
    if (existing) {
      clearTimeout(existing)
      timers.current.delete(id)
    }
    setItems((prev) => prev.filter((t) => t.id !== id))
  }

  useEffect(() => {
    const off = poe2.on('toast', (t) => {
      const id = t.id || `toast-${Date.now()}`
      const toast: Toast = { ...t, id }
      setItems((prev) => [...prev.filter((x) => x.id !== id).slice(-3), toast])

      const prevTimer = timers.current.get(id)
      if (prevTimer) clearTimeout(prevTimer)
      const ttl = toast.ttlMs ?? 4500
      if (ttl > 0) {
        timers.current.set(
          id,
          setTimeout(() => dismiss(id), ttl)
        )
      }
    })
    return () => {
      off()
      for (const timer of timers.current.values()) clearTimeout(timer)
      timers.current.clear()
    }
  }, [])

  const runAction = (toastId: string, act: ToastAction): void => {
    const fn = poe2.invoke as (name: InvokeName, ...args: unknown[]) => Promise<unknown>
    void fn(act.invoke, ...(act.args ?? []))
    dismiss(toastId)
  }

  if (items.length === 0) return null

  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {items.map((t) => {
        const actions = t.actions ?? (t.action ? [t.action] : [])
        return (
          <div key={t.id} className={`toast-item tone-${t.tone ?? 'info'}`}>
            <span className="toast-text">{t.text}</span>
            <div className="toast-actions">
              {actions.map((act, idx) => (
                <button
                  key={idx}
                  type="button"
                  className="btn btn-sm btn-primary"
                  onClick={() => runAction(t.id, act)}
                >
                  {act.label}
                </button>
              ))}
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => dismiss(t.id)}
                aria-label="Dismiss notification"
              >
                ✕
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}
