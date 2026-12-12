import { useEffect, useState, useRef } from 'react'
import type { SkillStep } from '@shared/poe2-types'
import { matchLinks, type LinkFocus, type LinkMatch } from '@shared/link-focus'
import { poe2 } from '@r/lib/bridge'
import { Art } from '@r/components/Art'
import '../styles/link-chooser.css'

type Filter = 'all' | 'missing' | number | { focus: LinkFocus; matches: LinkMatch[] }

export function useLinkChooser(
  step: SkillStep | undefined,
  identity: string,
  open: boolean,
  byGroup: number[]
) {
  const [filter, select] = useState<Filter>('all')
  const body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    select('all')
  }, [identity, open])
  useEffect(() => {
    if (open && step)
      return poe2.on('companion:inspect', (focus) => {
        const matches = matchLinks(step, focus)
        if (matches.length) select({ focus, matches })
      })
  }, [open, step])
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0
  }, [filter, identity])
  const matches = typeof filter === 'object' ? filter.matches : []
  const visible = (i: number) =>
    filter === 'all' ||
    (filter === 'missing'
      ? !!byGroup[i]
      : typeof filter === 'number'
        ? filter === i
        : matches.some((m) => m.group === i))
  const highlight = (i: number, j?: number) => matches.some((m) => m.group === i && m.socket === j)
  const visibleCount = step?.groups.filter((_, i) => visible(i)).length ?? 0
  const focused = typeof filter === 'object' ? filter.focus.name : undefined
  const bar = step && step.groups.length > 0 && (
    <div className="lc-choice">
      <div className="lc-row">
        <button onClick={() => select('all')} aria-pressed={filter === 'all'}>
          All
        </button>
        <button
          onClick={() => select(filter === 'missing' ? 'all' : 'missing')}
          aria-pressed={filter === 'missing'}
        >
          Missing · {byGroup.reduce((a, b) => a + b, 0)}
        </button>
        <div
          className="lc-rail"
          onWheel={(e) => {
            if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) e.currentTarget.scrollLeft += e.deltaY
          }}
        >
          {step.groups.map((g, i) =>
            g.enabled === false ? null : (
              <button
                key={g.id + '-' + i}
                title={g.active.name + ' · ' + byGroup[i] + ' missing'}
                aria-label={'Show ' + g.active.name}
                aria-pressed={filter === i || (!!focused && visible(i))}
                onClick={() => select(filter === i ? 'all' : i)}
              >
                <Art name={g.active.name} icon={g.active.icon} size={26} />
                {byGroup[i] > 0 && <small>{byGroup[i]}</small>}
              </button>
            )
          )}
        </div>
      </div>
      {focused && (
        <button className="lc-focus" onClick={() => select('all')} title="Return to all skills">
          <span>{focused}</span>
          <b>
            {visibleCount} {visibleCount === 1 ? 'skill' : 'skills'} · ×
          </b>
        </button>
      )}
    </div>
  )
  return { visible, highlight, bar, body, empty: filter === 'missing' && visibleCount === 0 }
}
