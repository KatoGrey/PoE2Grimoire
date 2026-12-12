import { useMemo, useRef, useState, type FormEvent } from 'react'
import { copiedAsk } from '@shared/comparables'
import { categories } from '@shared/economy'
import { priceName, priceTarget } from '@shared/price'
import { poe2 } from '@r/lib/bridge'
import { parseManualCheck } from '../../../main/poe2/manual-check'
import '../styles/item-paste.css'

export const itemExamples = {
  'Currency stack': [
    'Item Class: Stackable Currency',
    'Rarity: Currency',
    'Divine Orb',
    '--------',
    'Stack Size: 3/10'
  ].join('\n'),
  'Rare boots': [
    'Item Class: Boots',
    'Rarity: Rare',
    'Rune March',
    'Rawhide Boots',
    '--------',
    'Evasion Rating: 38',
    '--------',
    'Requirements:',
    'Level: 52',
    '--------',
    'Item Level: 74',
    '--------',
    '25% increased Movement Speed',
    '+90 to maximum Life',
    '+29% to Cold Resistance'
  ].join('\n')
}

function Preview({ result }: { result: ReturnType<typeof parseManualCheck> }) {
  if (!result.ok) return <small className="tr-error">{result.error}</small>
  const { item, stack, asking } = result
  const category = priceTarget(item)
  const details = [
    'baseType' in item && item.name !== item.baseType && item.baseType,
    'ilvl' in item && item.ilvl && 'Item level ' + item.ilvl,
    category ? categories[category] : item.kind === 'equipment' ? 'Compare rolls' : item.kind.replace('_', ' '),
    asking && 'Ask · ' + copiedAsk(asking)
  ]
  return (
    <div className="ip-summary">
      <strong>{stack && stack > 1 ? stack + ' × ' : ''}{priceName(item)}</strong>
      <small>{details.filter(Boolean).join(' · ')}</small>
    </div>
  )
}

export function ItemPaste({
  league,
  prices,
  onChecked
}: {
  league: string
  prices: boolean
  onChecked: (id: string) => void
}) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const preview = useMemo(() => parseManualCheck(text, league), [text, league])
  const empty = !text.trim()
  const change = (value: string) => {
    setText(value)
    setError('')
  }
  const replace = (value: string) => {
    change(value)
    field.current?.focus()
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!preview.ok || pending) return
    setPending(true)
    setError('')
    try {
      const result = await poe2.invoke('checks:paste', text, league)
      if (!result.ok) setError(result.error)
      else onChecked(result.id)
    } catch {
      setError('Could not check this item. Try again.')
    } finally {
      setPending(false)
    }
  }
  return (
    <form id="trade-paste" className="tr-form ip-form" onSubmit={submit} aria-label="Paste item">
      <label>
        <span className="ip-title">English item text <span>{league}</span></span>
        <textarea
          className="field-input"
          autoFocus
          ref={field}
          aria-label="English item text"
          aria-invalid={!empty && !preview.ok}
          aria-describedby="trade-preview"
          autoComplete="off"
          spellCheck={false}
          readOnly={pending}
          placeholder={'Paste one item here, including\nItem Class, Rarity and stats.'}
          rows={6}
          value={text}
          onChange={(e) => change(e.target.value)}
          onKeyDown={(e) => {
            if (e.ctrlKey && e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              e.stopPropagation()
              if (!e.repeat) e.currentTarget.form?.requestSubmit()
            }
          }}
        />
      </label>
      {empty && (
        <div className="tr-row ip-examples">
          <small>Try an example</small>
          {Object.entries(itemExamples).map(([label, value]) => (
            <button key={label} type="button" className="btn btn-sm" onClick={() => replace(value)}>
              {label}
            </button>
          ))}
        </div>
      )}
      <div id="trade-preview" aria-live="polite">
        {!empty && <Preview result={preview} />}
        {error && <small className="tr-error">{error}</small>}
      </div>
      <small>
        {prices ? 'Checks use public market data.' : 'Prices are off. You can still check the item locally.'}
        {' '}Item text stays on this PC for this session.
      </small>
      <div className="tr-row ip-actions">
        <button type="button" className="btn btn-ghost btn-sm" disabled={!text || pending} onClick={() => replace('')}>
          Clear text
        </button>
        <button type="submit" className="btn btn-primary" disabled={!preview.ok || pending} aria-keyshortcuts="Control+Enter">
          {pending ? 'Checking…' : 'Check item'} <kbd>Ctrl+Enter</kbd>
        </button>
      </div>
    </form>
  )
}
