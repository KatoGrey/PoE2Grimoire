import { useEffect, useRef, useState } from 'react'
import { Art } from '@r/components/Art'
import { askAnalysis, copiedAsk } from '@shared/comparables'
import { rateTable } from '@shared/appraisal'
import { useListingTime } from '@r/components/ListingAppraisal'
import { Comparables } from '@r/components/Comparables'
import { DropComparison } from '@r/components/DropComparison'
import { ItemPaste } from '@r/components/ItemPaste'
import { GearComparison } from '@r/hud/GearComparison'
import { verdictForSlot } from '@shared/gear-comparison'
import { gearChecked } from '@shared/gear-progress'
import { PricePanel } from '@r/components/PricePanel'
import { canPlanCraft, inspectGear, inspectionQuote } from '@r/lib/inspection'
import { useRates } from '@r/lib/quotes'
import { priceLeague, showStreamPrices, StreamPriceHelp } from './Home'
import { formatRelativeTime, poe2, resolveOverlayBuildMeta } from '@r/lib/bridge'
import type { AppState } from '@shared/types'
import { GEAR_SLOT_LABELS, type BubblePayload, type GearSlotKey, type Poe2BuildSheet } from '@shared/poe2-types'
import {
  checkDetails,
  filterChecks,
  bestGoalMatch,
  gearPlan,
  loadTargets,
  officialSearch,
  statSearch,
  tradePage,
  type CheckFilter,
  type TradeTarget
} from '@shared/trade'
import '../styles/trade.css'

const TARGET_KEY = 'grimoire.trade.targets.v1'
const sections = ['Recent', 'Upgrades', 'Saved', 'Compare'] as const
const filters: [CheckFilter, string][] = [
  ['all', 'All checks'],
  ['quoted', 'With price'],
  ['listed', 'With an ask'],
  ['equipment', 'Equipment'],
  ['allGoals', 'All goals met'],
  ['anyGoal', 'Any goal met'],
  ['Build fit', 'Build fit only'],
  ['upgrade', 'Upgrades'],
  ['craft', 'Craft'],
  ['sidegrade', 'Sidegrades'],
  ['sell', 'Skip / sell'],
  ['gem', 'Gems'],
  ['waystone', 'Waystones'],
  ['inlay', 'Market']
]
const amount = (n: number) => n.toLocaleString('en-US', { maximumSignificantDigits: 5 })
const range = (low: number, high: number, unit: string) =>
  (low === high ? amount(low) : amount(low) + ' – ' + amount(high)) + ' ' + unit

function Scales() {
  return (
    <svg
      width="42"
      height="42"
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.45"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path strokeOpacity=".43" d="M24 2 45 15v18L24 46 3 33V15Z" />
      <path d="m24 7 3 4-3 4-3-4zM24 15v18m-6 3 6-4 6 4M7 15l14-4m6 0 14 4M7 26l5-12 5 12m14 0 5-12 5 12" />
      <path fill="currentColor" fillOpacity=".32" d="M5 26h14q-7 10-14 0Zm24 0h14q-7 10-14 0Z" />
    </svg>
  )
}

interface Actions {
  league: string
  stream: boolean
  copy: (value: string) => void
  open: (url: string) => void
  save: (term: string, notes: string, league: string) => void
}

function SearchActions({
  term,
  notes,
  actions,
  league = actions.league
}: {
  term: string
  notes: string
  actions: Actions
  league?: string
}) {
  return (
    <>
      <div className="tr-term">
        <span>Search for</span>
        <strong className="selectable">{term}</strong>
      </div>
      <div className="tr-row">
        <button className="btn btn-primary" onClick={() => actions.copy(term)}>
          Copy term
        </button>
        <button className="btn" onClick={() => actions.save(term, notes, league)}>
          Save target
        </button>
        <button
          className="btn btn-ghost"
          onClick={() => actions.open(tradePage(league))}
          title={'Open the official trade page for ' + league + ' and paste your term'}
        >
          Trade site ↗
        </button>
      </div>
    </>
  )
}

function JournalEntry({
  check,
  actions,
  first,
  focused,
  prices,
  history
}: {
  check: BubblePayload
  actions: Actions
  first: boolean
  focused: boolean
  prices: boolean
  history: BubblePayload[]
}) {
  const [expanded, setExpanded] = useState(first)
  const [started, setStarted] = useState(first)
  const goal = bestGoalMatch(check)
  const [slot, setSlot] = useState<GearSlotKey | undefined>(goal?.hits ? goal.slot : undefined)
  const league = check.price?.league || actions.league
  const current = prices && expanded && league === actions.league
  const { data } = useRates(league, current)
  const currencySnapshot = current ? data : undefined
  const d = checkDetails(
    check.kind === 'equipment' && slot ? { ...check, verdict: verdictForSlot(check.verdict, slot) } : check
  )
  const pasted = check.source === 'paste'
  const copySource = check.source === 'ee2-ctrl-d' ? 'EE2' : 'Ctrl+C'
  const source = pasted ? 'Pasted' : actions.stream ? 'Local check' : copySource
  const price = check.price
  const now = useListingTime(prices ? [price?.fetched] : [])
  const quote = prices ? inspectionQuote(price, actions.league, now, d.name) : null
  const ask = copiedAsk(price?.asking)
  const total = quote && range(quote.totalLow, quote.totalHigh, quote.unit)
  const item = check.kind === 'equipment' ? check.verdict.item :
    check.copied?.kind === 'equipment' ? check.copied : undefined
  const badge = check.kind === 'equipment' ? inspectGear(verdictForSlot(check.verdict, slot)).badge : d.badge
  const market = price && (
    <PricePanel price={price} itemName={d.name} enabled={prices} league={actions.league} pasted={pasted} stream={actions.stream} />
  )
  const raw =
    check.kind === 'equipment'
      ? check.verdict.item.raw
      : check.kind === 'waystone'
        ? check.verdict.waystone.raw
        : check.kind === 'gem'
          ? check.entry.raw
          : (check.copied?.raw ?? '')
  const icon = check.kind === 'inlay' ? check.hint.icon : check.icon
  const notes = [d.name !== d.term && d.name, ...d.mods].filter(Boolean).join('\n')
  return (
    <details
      className="tr-item"
      open={expanded}
      onToggle={(e) => {
        if (e.currentTarget.open) setStarted(true)
        setExpanded(e.currentTarget.open)
      }}
    >
      <summary>
        <Art icon={icon} name={d.name} size={34} gear={check.kind !== 'gem'} />
        <span className="tr-label">
          <b>{d.name}</b>
          <small title={new Date(check.at).toLocaleString()}>
            {source} · {formatRelativeTime(check.at)} · {league}
          </small>
          {goal && <small className="tr-goal" data-complete={goal.hits === goal.total}>
            {GEAR_SLOT_LABELS[goal.slot]} · {goal.hits}/{goal.total} goals at check time
          </small>}
        </span>
        <span className="tr-flag" data-result={badge}>
          {badge}
          {ask ? <strong>Ask · {ask}</strong> : total && <strong>Est. · {total}</strong>}
        </span>
      </summary>
      <div className="tr-detail">
        {league !== actions.league && (
          <div className="tr-league-note">
            Checked in {league}. The current league is {actions.league}.
          </div>
        )}
        {started && (check.kind === 'equipment' ? (
          <>
            <div className="inspect-meta">
              <span>{check.verdict.item.rarity}</span>
              <span>{check.verdict.item.baseType}</span>
              {check.verdict.item.ilvl && <span>iLvl {check.verdict.item.ilvl}</span>}
              {check.verdict.item.weaponDps && <span>{check.verdict.item.weaponDps.total} DPS</span>}
            </div>
            <GearComparison verdict={check.verdict} slot={slot} onSlotChange={setSlot}>
              {market}
            </GearComparison>
          </>
        ) : (
          <>
            <strong>{d.headline}</strong>
            {d.advice.map((line, i) => <div key={i}>{line}</div>)}
            {market}
          </>
        ))}
        <SearchActions term={d.term} actions={actions} notes={notes} league={price?.league} />
        {item && canPlanCraft(item) && (
          <button type="button" className="btn btn-sm" onClick={() => void poe2.invoke('checks:craft', check.id)}>
            Craft Studio
          </button>
        )}
        {started && (
          <Comparables
            expanded={focused}
            history={history}
            check={check}
            league={league}
            stream={actions.stream}
            snapshot={currencySnapshot}
            copy={actions.copy}
            open={actions.open}
          />
        )}
        {!pasted && !actions.stream && price && !price.category && !price.asking && check.kind === 'equipment' && (
          <small>Use Ctrl+D over this item for an Exiled Exchange 2 price check.</small>
        )}
        {d.mods.length > 0 && (
          <div className="tr-lines">
            {d.mods.map((mod, i) => (
              <button
                key={i}
                onClick={() => actions.copy(statSearch(mod))}
                title={'Copy “' + statSearch(mod) + '”'}
              >
                {mod}
              </button>
            ))}
          </div>
        )}
        {raw && (
          <button className="btn btn-ghost btn-sm" onClick={() => actions.copy(raw)}>
            Copy original item text
          </button>
        )}
      </div>
    </details>
  )
}

function Journal({
  state,
  actions,
  clear,
  onChecked,
  focus
}: {
  state: AppState
  actions: Actions
  clear: () => void
  onChecked: (id: string) => void
  focus?: string
}) {
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<CheckFilter>('all')
  const [confirm, setConfirm] = useState(false)
  const [pasting, setPasting] = useState(false)
  const checks = state.recentChecks ?? []
  const rows = filterChecks(checks, query, filter)
  const requested = rows.findIndex((c) => c.id === focus)
  if (requested > 0 && rows[requested].source !== 'paste') rows.unshift(...rows.splice(requested, 1))
  return (
    <section className="tr-panel tr-recent">
      <div className="tr-heading">
        <h3>{actions.stream ? (checks.length ? 'Local checks' : 'Stream prices') : 'Recent checks'}</h3>
        {(!actions.stream || !!checks.length) && (
          <span>
            {rows.length} / {checks.length}
          </span>
        )}
        <div className="ip-actions-head">
          <button
            className="btn btn-sm"
            aria-expanded={pasting}
            aria-controls={pasting ? 'trade-paste' : undefined}
            onClick={() => {
              setConfirm(false)
              setPasting(!pasting)
            }}
          >
            {pasting ? 'Close paste' : 'Paste item'}
          </button>
          {!!checks.length && !pasting && (
            <button className="btn btn-ghost btn-sm" onClick={() => setConfirm(!confirm)}>
              {confirm ? 'Cancel' : 'Clear'}
            </button>
          )}
        </div>
      </div>
      {pasting && (
        <ItemPaste league={actions.league} prices={state.settings.inlay.prices} onChecked={onChecked} />
      )}
      <DropComparison checks={checks} />
      {actions.stream && !pasting && (
        <div className={checks.length ? 'tr-form' : 'tr-empty'}>
          <StreamPriceHelp state={state} />
          <small>Paste an item here or copy one in a local game to add a check.</small>
          <button className="btn btn-sm" onClick={() => void poe2.invoke('ui:tab', 'market')}>
            Search market
          </button>
        </div>
      )}
      {confirm && !!checks.length && (
        <div className="tr-row tr-confirm">
          Clear all {checks.length} checks?
          <button
            className="btn btn-danger"
            onClick={() => {
              setConfirm(false)
              clear()
            }}
          >
            Clear history
          </button>
        </div>
      )}
      {checks.length ? (
        <>
          <div className="tr-filters">
            <input
              className="field-input"
              type="search"
              aria-label="Search recent checks"
              placeholder="Name, mod or league"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <select
              className="field-select"
              aria-label="Filter checks"
              value={filter}
              onChange={(e) => setFilter(e.target.value as CheckFilter)}
            >
              {filters.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          {!rows.length && (
            <div className="tr-empty">
              No matching checks.
              <button
                className="btn"
                onClick={() => {
                  setFilter('all')
                  setQuery('')
                }}
              >
                Reset filters
              </button>
            </div>
          )}
          <div className="tr-list">
            {rows.map((check, i) => (
              <JournalEntry
                key={check.id}
                check={check}
                first={!i}
                focused={check.id === focus}
                actions={actions}
                prices={state.settings.inlay.prices}
                history={checks}
              />
            ))}
          </div>
        </>
      ) : actions.stream || pasting ? null : (
        <div className="tr-empty">
          <kbd>Ctrl + C</kbd>
          <strong>Paste an item here or copy one in game</strong>
          {state.settings.ee2.watchClipboard
            ? 'Point at an item and copy it in game. Your last 40 checks stay here for this session.'
            : 'Turn on clipboard checks in Settings to log copied items.'}
          {!state.following && <span>Follow a build for gear verdicts and gem advice.</span>}
          {!state.settings.inlay.prices && (
            <span>Enable prices for supported currency and unique estimates.</span>
          )}
        </div>
      )}
    </section>
  )
}

function Upgrades({ state, actions }: { state: AppState; actions: Actions }) {
  const key = state.following?.key ?? state.activeKey ?? state.library.find((e) => e.hasBuild)?.key
  const { entry, variantIndex } = resolveOverlayBuildMeta(state.library, state.following, key)
  const [sheet, setSheet] = useState<Poe2BuildSheet | null>()
  const [pendingOnly, setPendingOnly] = useState(true)
  useEffect(() => {
    setSheet(undefined)
    if (!key) return
    let active = true
    void poe2
      .invoke('build:get', key, variantIndex)
      .then((next) => {
        if (active) setSheet(next)
      })
      .catch(() => {
        if (active) setSheet(null)
      })
    return () => {
      active = false
    }
  }, [key, variantIndex, entry?.capturedAt, state.gameData.updatedAt, state.character.level])

  const plans = [...(sheet?.gear ?? []), ...(sheet?.jewels ?? [])]
    .map(gearPlan)
    .filter((plan) => plan !== null)
    .filter(({ item }) => !pendingOnly || !gearChecked(entry, variantIndex, item))
  return (
    <section className="tr-panel tr-upgrades">
      <div className="tr-heading">
        <h3>Build upgrades</h3>
        {sheet && (
          <label className="tr-toggle">
            <input
              className="poe-check"
              type="checkbox"
              checked={pendingOnly}
              onChange={(e) => setPendingOnly(e.target.checked)}
            />
            Still needed
          </label>
        )}
      </div>
      {sheet ? (
        <>
          <div className="tr-build">
            <b>{entry?.customName || sheet.title}</b>
            <small>
              {sheet.variantName} · {key?.startsWith('native:') ? 'Imported gear' : 'Maxroll priorities'}
            </small>
          </div>
          {!plans.length && (
            <div className="tr-empty">
              {pendingOnly ? 'No pending gear in this variant.' : 'No gear targets in this variant.'}
            </div>
          )}
          <div className="tr-list">
            {plans.map(({ item, term, required, optional }, index) => {
              const mods = required.length || optional.length ? [] : item.explicits
              const notes = [
                item.slotLabel,
                ...required,
                ...optional.map((x) => 'Optional · ' + x),
                ...mods
              ].join('\n')
              const equipped = item.slot !== 'Jewel' && state.character.equipped[item.slot]
              return (
                <details className="tr-item" key={sheet.key + variantIndex + item.slot + index} open={!index}>
                  <summary>
                    <Art icon={item.icon} name={term} size={34} gear />
                    <span className="tr-label">
                      <small>{item.slotLabel}</small>
                      <b>{term}</b>
                    </span>
                    {required.length > 0 && <span className="tr-flag">{required.length} required</span>}
                  </summary>
                  <div className="tr-detail">
                    {equipped && <div>Equipped · {equipped.name || equipped.baseType}</div>}
                    {item.notes && <div>{item.notes}</div>}
                    {(
                      [
                        ['Required', required],
                        ['Optional', optional],
                        ['Example rolls', mods]
                      ] as const
                    ).map(
                      ([title, stats]) =>
                        stats.length > 0 && (
                          <div className="tr-lines" key={title}>
                            <small>{title}</small>
                            {stats.map((text, i) => (
                              <button
                                key={i}
                                title={'Copy “' + statSearch(text) + '”'}
                                onClick={() => actions.copy(statSearch(text))}
                              >
                                {text}
                              </button>
                            ))}
                          </div>
                        )
                    )}
                    <SearchActions term={term} actions={actions} notes={notes} />
                  </div>
                </details>
              )
            })}
          </div>
        </>
      ) : key && sheet === undefined ? (
        <div className="tr-empty">Loading gear…</div>
      ) : (
        <div className="tr-empty">
          <strong>Shop from your build</strong>
          Follow a build to see target bases, required stats and optional rolls.
          <button className="btn" onClick={() => void poe2.invoke('ui:tab', 'library')}>
            Open library
          </button>
        </div>
      )}
    </section>
  )
}

function Saved({
  actions,
  targets,
  persist
}: {
  actions: Actions
  targets: TradeTarget[]
  persist: (next: TradeTarget[], message: string) => boolean
}) {
  const [draft, setDraft] = useState<TradeTarget>()
  const [confirmId, setConfirmId] = useState('')
  const [query, setQuery] = useState('')
  const bookmark = officialSearch(draft?.url ?? '')
  const mismatch = bookmark && bookmark.league !== draft?.league
  const badLink = !!draft?.url.trim() && (!bookmark || !!mismatch)
  const visible = targets.filter((t) =>
    [t.league, t.term, t.notes].join(' ').toLowerCase().includes(query.trim().toLowerCase())
  )
  return (
    <section className="tr-panel tr-saved">
      <div className="tr-heading">
        <h3>Saved targets</h3>
        <span>{targets.length}</span>
        {!draft && (
          <button
            className="btn btn-sm"
            onClick={() => setDraft({ id: '', term: '', notes: '', league: actions.league, url: '' })}
          >
            + New
          </button>
        )}
      </div>
      {draft ? (
        <form
          className="tr-form"
          onSubmit={(e) => {
            e.preventDefault()
            if (!draft.term.trim() || badLink) return
            const entry = {
              id: draft.id || crypto.randomUUID(),
              term: draft.term.trim(),
              notes: draft.notes.trim(),
              league: draft.league,
              url: bookmark?.url || ''
            }
            if (persist([entry, ...targets.filter((t) => t.id !== entry.id)], 'Target saved')) {
              setQuery('')
              setDraft(undefined)
            }
          }}
        >
          <label>
            Item or base
            <input
              className="field-input"
              required
              maxLength={160}
              value={draft.term}
              placeholder="Ruby Ring"
              onChange={(e) => setDraft({ ...draft, term: e.target.value })}
            />
          </label>
          <label>
            Stats and budget
            <textarea
              className="field-textarea"
              rows={3}
              maxLength={4000}
              value={draft.notes}
              placeholder="85 life, cold resistance, up to 12 ex"
              onChange={(e) => setDraft({ ...draft, notes: e.target.value })}
            />
          </label>
          <label>
            Official search link · optional
            <input
              className="field-input"
              maxLength={800}
              value={draft.url}
              aria-invalid={badLink}
              placeholder="https://www.pathofexile.com/trade2/search/…"
              onChange={(e) => setDraft({ ...draft, url: e.target.value })}
            />
          </label>
          {mismatch ? (
            <div className="tr-row">
              <small className="tr-error">
                Search belongs to {bookmark.league}. Target belongs to {draft.league}.
              </small>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setDraft({ ...draft, league: bookmark.league })}
              >
                Move target to {bookmark.league}
              </button>
            </div>
          ) : badLink ? (
            <small className="tr-error">Paste the PoE 2 results page ending in a search ID.</small>
          ) : (
            <small>League · {bookmark?.league || draft.league}</small>
          )}
          <div className="tr-row">
            <button type="submit" className="btn btn-primary" disabled={badLink || !draft.term.trim()}>
              Save target
            </button>
            <button type="button" className="btn" onClick={() => setDraft(undefined)}>
              Cancel
            </button>
          </div>
        </form>
      ) : !targets.length ? (
        <div className="tr-empty">
          <strong>Keep a shortlist on this device</strong>
          Save an item from your checks or build. Add an official results link to reopen the same search
          later.
        </div>
      ) : (
        <>
          <input
            type="search"
            className="field-input tr-find"
            aria-label="Search saved targets"
            placeholder="Item, stat or league"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          {!visible.length && <div className="tr-empty">No matching targets.</div>}
          <div className="tr-list">
            {visible.map((t) => (
              <details className="tr-item" key={t.id}>
                <summary>
                  <span className="tr-label">
                    <b>{t.term}</b>
                    <small>{t.league}</small>
                  </span>
                  {t.url && <span className="tr-flag">Linked</span>}
                </summary>
                <div className="tr-detail">
                  {t.notes && <div className="tr-notes selectable">{t.notes}</div>}
                  <div className="tr-row">
                    <button className="btn btn-primary" onClick={() => actions.copy(t.term)}>
                      Copy term
                    </button>
                    <button
                      className="btn"
                      onClick={() => actions.open(officialSearch(t.url)?.url || tradePage(t.league))}
                    >
                      {t.url ? 'Open search ↗' : 'Trade site ↗'}
                    </button>
                    <button
                      className="btn btn-ghost"
                      onClick={() => {
                        setDraft(t)
                        setConfirmId('')
                      }}
                    >
                      Edit
                    </button>
                    {confirmId === t.id ? (
                      <>
                        <button
                          className="btn btn-danger"
                          onClick={() => {
                            if (
                              persist(
                                targets.filter((x) => x.id !== t.id),
                                'Target removed'
                              )
                            )
                              setConfirmId('')
                          }}
                        >
                          Confirm removal
                        </button>
                        <button className="btn btn-ghost" onClick={() => setConfirmId('')}>
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button className="btn btn-ghost" onClick={() => setConfirmId(t.id)}>
                        Remove
                      </button>
                    )}
                  </div>
                </div>
              </details>
            ))}
          </div>
        </>
      )}
    </section>
  )
}

function Compare({ league, pricesEnabled }: { league: string; pricesEnabled: boolean }) {
  const [prices, setPrices] = useState('')
  const [quantity, setQuantity] = useState('1')
  const [unit, setUnit] = useState('ex')
  const { data } = useRates(league, pricesEnabled && !!prices.trim())
  const now = useListingTime([data?.fetched])
  const { summary, errors } = askAnalysis(prices, unit, pricesEnabled ? rateTable(data, league, now) : {})
  const qty = Number(quantity)
  const total =
    summary &&
    /^\d+$/.test(quantity) &&
    Number.isSafeInteger(qty) &&
    qty > 0 &&
    Number.isFinite(summary.median * qty)
      ? summary.median * qty
      : null
  return (
    <section className="tr-panel tr-compare">
      <div className="tr-heading">
        <h3>Compare listings</h3>
        <button
          className="btn btn-sm btn-ghost"
          onClick={() => {
            setPrices('')
            setQuantity('1')
          }}
        >
          Reset
        </button>
      </div>
      <div className="tr-form">
        <label>
          Asking prices · {league}
          <textarea
            className="field-textarea"
            rows={3}
            placeholder={'8 ex\n18 ex / 2\n0.5 div'}
            maxLength={600}
            value={prices}
            onChange={(e) => setPrices(e.target.value)}
          />
        </label>
        <div className="tr-pair">
          <label>
            Currency
            <select className="field-select" value={unit} onChange={(e) => setUnit(e.target.value)}>
              <option value="ex">Exalted</option>
              <option value="div">Divine</option>
              <option value="c">Chaos</option>
              <option value="regal">Regal</option>
            </select>
          </label>
          <label>
            Quantity
            <input
              className="field-input"
              type="number"
              min="1"
              step="1"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
            />
          </label>
        </div>
        {summary && total !== null ? (
          <div className="tr-quote num" aria-live="polite">
            <small>
              {summary.count} listing{summary.count === 1 ? '' : 's'} ·{' '}
              {range(summary.low, summary.high, unit)}
            </small>
            <b>
              Median · {amount(summary.median)} {unit} each
            </b>
            <span>
              At the median · {amount(total)} {unit} for {quantity}
            </span>
          </div>
        ) : (
          <small className={prices.trim() ? 'tr-error' : ''}>
            {prices.trim()
              ? errors[0] || 'Use positive prices and a whole quantity.'
              : 'Enter prices or item lots. Bare prices use the selected currency. Mixed prices need current league rates.'}
          </small>
        )}
      </div>
    </section>
  )
}

export function Trade({ state }: { state: AppState }) {
  const [section, setSection] = useState<(typeof sections)[number]>('Recent')
  const [status, setStatus] = useState('')
  const scroll = useRef<HTMLDivElement>(null)
  const [focusCheck, setFocusCheck] = useState<{ id: string; at: number }>()
  const openCheck = (id: string) => {
    setSection('Recent')
    setFocusCheck({ id, at: Date.now() })
    scroll.current?.scrollTo(0, 0)
  }
  useEffect(
    () =>
      poe2.on('command', (cmd) => {
        if (cmd.type === 'inspectTrade') openCheck(cmd.id)
      }),
    []
  )
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const [targets, setTargets] = useState(() => {
    try {
      return loadTargets(localStorage.getItem(TARGET_KEY))
    } catch {
      return []
    }
  })
  const notify = (message: string) => {
    clearTimeout(timer.current)
    setStatus(message)
    timer.current = setTimeout(() => setStatus(''), 3200)
  }
  const persist = (next: TradeTarget[], message: string) => {
    try {
      localStorage.setItem(TARGET_KEY, JSON.stringify(next))
      setTargets(next)
      notify(message)
      return true
    } catch {
      notify('Could not save targets on this device.')
      return false
    }
  }
  const stream = showStreamPrices(state)
  const actions: Actions = {
    league: priceLeague(state),
    stream,
    copy: (text) =>
      void poe2.invoke('app:copy', text).then(
        () => notify(stream ? 'Copied on this PC' : 'Copied to clipboard'),
        () => notify('Copy failed')
      ),
    open: (url) => {
      if (!url) return notify('Check the league name in Settings.')
      void poe2.invoke('trade:open', url).catch(() => notify('Could not open the trade site.'))
    },
    save: (term, notes, league) => {
      if (targets.some((t) => t.league === league && t.term === term && t.notes === notes)) {
        notify('Already in saved targets')
        return
      }
      persist(
        [{ term, notes, league, id: crypto.randomUUID(), url: '' }, ...targets],
        'Added to saved targets'
      )
    }
  }

  return (
    <div className="trade-view">
      <div className="tr-head">
        <Scales />
        <div>
          <h2>Trade desk</h2>
          <small>{actions.league}</small>
        </div>
        <button className="btn btn-primary" onClick={() => actions.open(tradePage(actions.league))}>
          PoE 2 Trade ↗
        </button>
      </div>
      <nav aria-label="Trade tools" className="tr-tabs">
        {sections.map((name) => (
          <button
            key={name}
            aria-pressed={section === name}
            onClick={() => {
              setSection(name)
              scroll.current?.scrollTo(0, 0)
            }}
          >
            {name}
          </button>
        ))}
      </nav>
      <div className="tr-scroll" ref={scroll}>
        <div className="tr-grid" data-active={section}>
          <Journal
            key={focusCheck?.at}
            focus={focusCheck?.id}
            onChecked={openCheck}
            state={state}
            actions={actions}
            clear={() => void poe2.invoke('checks:clear').catch(() => notify('Could not clear history.'))}
          />
          <Upgrades state={state} actions={actions} />
          <div className="tr-tools">
            <Saved actions={actions} targets={targets} persist={persist} />
            <Compare key={actions.league} league={actions.league} pricesEnabled={state.settings.inlay.prices} />
          </div>
        </div>
        <div className="tr-help">
          Copy a term and paste it on the official trade site. Estimates can differ from listings and sale
          prices.
        </div>
      </div>
      <div className="tr-status" role="status">
        {status}
      </div>
    </div>
  )
}
