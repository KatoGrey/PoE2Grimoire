import { useEffect, useState, useRef } from 'react'
import type { SkillStep } from '@shared/poe2-types'
import { inspectLinks, type LinkFocus, type LinkMatch } from '@shared/link-focus'
import { poe2 } from '@r/lib/bridge'
import { loadLinkSelection, saveLinkSelection } from '@r/lib/skill-preferences'
import { Art } from '@r/components/Art'
import '../styles/link-chooser.css'

type Filter = 'all' | 'missing' | number | { focus: LinkFocus; matches: LinkMatch[] }

export function useLinkChooser(
  step: SkillStep,
  guideKey: string,
  variantIndex: number,
  open: boolean,
  byGroup: number[],
  preview: boolean
) {
  // The parent keys this view to the open stage. Inspections and shopping are transient.
  const [selection, setSelection] = useState(() => preview ? 'all' as const : loadLinkSelection(guideKey, variantIndex, step))
  const [filter, select] = useState<Filter>(selection)
  const choose = (next: 'all' | number) => {
    setSelection(next)
    select(next)
    if (!preview) saveLinkSelection(guideKey, variantIndex, step, next)
  }
  const body = useRef<HTMLDivElement>(null)
  const rail = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (open)
      return poe2.on('companion:inspect', (focus) => {
        const inspection = inspectLinks(step, focus)
        if (inspection) select(inspection)
      })
  }, [open, step])
  useEffect(() => {
    if (!body.current) return
    body.current.scrollTop = 0
    const frame = body.current.closest('.companion-frame')
    if (frame) frame.scrollTop = 0
    const selected = rail.current?.querySelector('[aria-pressed="true"]')
    selected?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
  }, [filter])
  const matches = typeof filter === 'object' ? filter.matches : []
  const visible = (i: number) =>
    filter === 'all' ||
    (filter === 'missing'
      ? !!byGroup[i]
      : typeof filter === 'number'
        ? filter === i
        : matches.some((m) => m.group === i))
  const highlight = (i: number, j?: number) => matches.some((m) => m.group === i && m.socket === j)
  const visibleCount = step.groups.filter((_, i) => visible(i)).length
  const focused = typeof filter === 'object' ? filter.focus.name : undefined
  const bar = step.groups.length > 0 && (
    <div className="lc-choice">
      <div className="lc-row">
        <button onClick={() => choose('all')} aria-pressed={filter === 'all'}>
          All
        </button>
        <button
          title="Shopping list for every missing gem in this stage"
          onClick={() => select(filter === 'missing' ? selection : 'missing')}
          aria-pressed={filter === 'missing'}
        >
          Missing · {byGroup.reduce((a, b) => a + b, 0)}
        </button>
        <div
          className="lc-rail"
          ref={rail}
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
                onClick={() => choose(filter === i ? 'all' : i)}
              >
                <Art name={g.active.name} icon={g.active.icon} size={26} />
                {byGroup[i] > 0 && <small>{byGroup[i]}</small>}
              </button>
            )
          )}
        </div>
      </div>
      {focused && (
        <button className="lc-focus" onClick={() => select(selection)} title="Return to your selection">
          <span>{focused}</span>
          <b>
            {visibleCount ? visibleCount + (visibleCount === 1 ? ' skill' : ' skills') : 'Back'} · ×
          </b>
        </button>
      )}
    </div>
  )
  const noMatch = !!focused && !visibleCount && (
    <div className="comp-empty compact">
      <span>No links for <b>{focused}</b> in {step?.name || 'this step'}.</span>
      <button type="button" className="btn btn-sm" onClick={() => choose('all')}>Show all skills</button>
    </div>
  )
  return { visible, highlight, bar, body, noMatch, shopping: filter === 'missing' }
}
