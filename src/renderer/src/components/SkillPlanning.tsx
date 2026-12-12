import { useState } from 'react'
import { poe2 } from '@r/lib/bridge'
import { acquisitionHint, shoppingText, type planSkillGems, type PlannedGem } from '@r/lib/skill-plan'
import { Art } from './Art'
import '../styles/skill-plan.css'

export function StageChanges({ changes }: { changes: string[] }) {
  return (
    <div className="skill-changes">
      {changes.length === 0 ? 'No changes to links or Spirit' : <>
        <div>{changes[0]}</div>
        {changes.length > 1 && (
          <details>
            <summary>{changes.length - 1} more {changes.length === 2 ? 'change' : 'changes'}</summary>
            {changes.slice(1).map((change, i) => <div key={i}>{change}</div>)}
          </details>
        )}
      </>}
    </div>
  )
}

interface SocketProps {
  name: string
  limit?: number
  setLimit?: (value?: number) => void
}

export function SocketControls({ name, limit, setLimit }: SocketProps) {
  if (!setLimit) return limit === undefined ? null : (
    <div className="skill-sockets">Your sockets · {limit}</div>
  )
  return (
    <div className="skill-sockets" role="group" aria-label={'Support sockets for ' + name}>
      <span>Your sockets</span>
      <div>
        {[undefined, 0, 1, 2, 3, 4, 5].map(n => (
          <button
            type="button"
            key={n ?? 'all'}
            title={n === undefined ? 'Show every planned support' : 'Use the first ' + n + ' sockets in guide order'}
            aria-label={n === undefined ? 'Show all supports for ' + name : n + (n === 1 ? ' socket for ' : ' sockets for ') + name}
            aria-pressed={limit === n}
            onClick={() => setLimit(n)}
          >{n ?? 'All'}</button>
        ))}
      </div>
    </div>
  )
}

interface ShoppingProps {
  plan: ReturnType<typeof planSkillGems>
  acquire?: (item: PlannedGem) => void
}

export function GemShoppingList({ plan, acquire }: ShoppingProps) {
  const [result, setResult] = useState<{ text: string; status: string }>()
  const text = shoppingText(plan)
  if (!text) return <div className="skill-shopping">All gems checked for this stage.</div>
  const copy = async () => {
    try {
      await poe2.invoke('app:copy', text)
      setResult({ text, status: 'Copied' })
    } catch {
      setResult({ text, status: 'Copy failed · retry' })
    }
  }
  const list = (label: string, items: PlannedGem[]) => items.length > 0 && (
    <section>
      <div className="skill-shopping-header">{label} · {items.length}</div>
      {items.map(item => {
        const { gem, socket, target, groupIndex } = item
        const name = gem.name + (target ? ' → ' + target + ' #' + socket : '')
        return (
          <div className="skill-shopping-item" key={groupIndex + '-' + (socket ?? 0)}>
            <Art icon={gem.icon} name={gem.name} size={26} />
            <div>
              <strong>{name}</strong>
              <small>{acquisitionHint(gem)}</small>
              {item.targetLevel && <small>{target} requires Lv {item.targetLevel}</small>}
              {item.needsSocket && <small>Needs socket {socket}</small>}
            </div>
            {acquire && <button type="button" className="btn btn-sm"
              aria-label={'Mark acquired · ' + name}
              title={'Mark ' + name + ' acquired'}
              onClick={() => acquire(item)}>✓</button>}
          </div>
        )
      })}
    </section>
  )
  return (
    <div className="skill-shopping">
      <div className="skill-shopping-head">
        <strong>Gem shopping list</strong>
        <button type="button" className="btn btn-sm" aria-live="polite" onClick={() => void copy()}>
          {result?.text === text ? result.status : 'Copy list'}
        </button>
      </div>
      {list('Now', plan.now)}
      {list('Later', plan.later)}
    </div>
  )
}
