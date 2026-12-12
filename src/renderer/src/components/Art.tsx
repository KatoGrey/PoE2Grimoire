import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import type { GemRef } from '@shared/poe2-types'
import { getMonogram } from '@r/lib/bridge'

export function Art({
  icon,
  name,
  size = 26,
  gear = false
}: {
  icon?: string
  name: string
  size?: number
  gear?: boolean
}) {
  const [failed, setFailed] = useState<string>()
  const [ready, setReady] = useState<string>()
  const tile = icon?.match(/#tile=(\d+)$/)
  const index = Number(tile?.[1] ?? 0)
  const src = tile ? icon!.split('#')[0] : icon
  return (
    <span
      className={'gr-art' + (gear ? ' gr-gear-art' : '')}
      aria-hidden="true"
      style={{ width: size, height: size }}
    >
      {(!src || failed === icon || ready !== src) && <span>{getMonogram(name)}</span>}
      {src && failed !== icon && (
        <img
          src={src}
          alt=""
          draggable={false}
          referrerPolicy="no-referrer"
          onError={() => setFailed(icon)}
          onLoad={(e) => {
            const { naturalWidth: w, naturalHeight: h } = e.currentTarget
            if (tile && (h * 16) / w <= Math.floor(index / 16)) setFailed(icon)
            else setReady(src)
          }}
          style={
            tile
              ? {
                  width: '1600%',
                  height: 'auto',
                  left: -(index % 16) * 100 + '%',
                  top: -Math.floor(index / 16) * 100 + '%'
                }
              : { width: '100%', height: '100%', objectFit: 'contain' }
          }
        />
      )}
    </span>
  )
}

export function GemDetail({ gem, label }: { gem: GemRef; label?: string }) {
  return (
    <div className="art-detail">
      <div className="art-heading">
        <Art icon={gem.icon} name={gem.name} size={42} />
        <div>
          <strong>{gem.name}</strong>
          <small>
            {[
              label || gem.kind,
              gem.attribute !== 'none' && gem.attribute.toUpperCase(),
              gem.uncutTier && 'Cut ' + gem.uncutTier
            ]
              .filter(Boolean)
              .join(' · ')}
          </small>
        </div>
      </div>
      {gem.description && <p>{gem.description}</p>}
      {gem.tags?.length ? <div className="art-tags">{gem.tags.slice(0, 6).join('  ·  ')}</div> : null}
    </div>
  )
}

// Render outside the scrolling grid, keep the anchor uncovered, and never take a click.
export function useInspect() {
  const [shown, setShown] = useState<{ el: HTMLElement; content: ReactNode }>()
  const tip = useRef<HTMLDivElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const clear = () => {
    clearTimeout(timer.current)
    setShown(undefined)
  }
  useEffect(() => {
    window.addEventListener('scroll', clear, true)
    window.addEventListener('blur', clear)
    return () => {
      clearTimeout(timer.current)
      window.removeEventListener('scroll', clear, true)
      window.removeEventListener('blur', clear)
    }
  }, [])
  useLayoutEffect(() => {
    if (!shown || !tip.current) return
    const r = shown.el.getBoundingClientRect(),
      box = tip.current
    const y = r.bottom + 8 + box.offsetHeight <= innerHeight ? r.bottom + 8 : r.top - box.offsetHeight - 8
    box.style.left = Math.max(6, Math.min(innerWidth - box.offsetWidth - 6, r.left)) + 'px'
    box.style.top = Math.max(6, Math.min(y, innerHeight - box.offsetHeight - 6)) + 'px'
  }, [shown])
  const inspect = (el: HTMLElement, content: ReactNode) => {
    clear()
    timer.current = setTimeout(() => {
      if (el.isConnected) setShown({ el, content })
    }, 180)
  }
  return {
    inspect,
    clear,
    tooltip:
      shown &&
      createPortal(
        <div className="art-pop" ref={tip} role="tooltip">
          {shown.content}
        </div>,
        document.body
      )
  }
}
