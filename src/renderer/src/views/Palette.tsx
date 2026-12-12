import { manualSkillStep } from '@shared/skill-selection'
import { useEffect, useRef, useState, type ComponentProps } from 'react'
import { findCommands, parseExchangeQuery } from '@shared/command-search'
import { TAB_LABELS, TAB_ORDER, TOOL_ORDER } from '@shared/tabs'
import type { AppState, LookupResult } from '@shared/types'
import { attrColor, poe2, rarityColor } from '@r/lib/bridge'
import { Art } from '@r/components/Art'
import { Sigil } from '@r/components/Sigil'
import { openMarket } from '@r/lib/market-intent'
import { routePin } from '@shared/route-card'
import { toggleHudPin } from '@r/lib/toggle-pin'
import '../styles/commands.css'

const KIND_LABELS: Record<LookupResult['kind'], string> = {
  build: 'Build',
  skill: 'Skill',
  support: 'Support',
  unique: 'Unique',
  item: 'Item',
  notable: 'Notable',
  keystone: 'Keystone',
  rune: 'Rune',
  anoint: 'Anoint'
}

type Action = {
  name: string
  terms?: string
  subtitle?: string
  sigil: ComponentProps<typeof Sigil>['name']
  type?: string
  execute: () => unknown
  result?: LookupResult
}
const run = (
  name: string,
  subtitle: string,
  sigil: Action['sigil'],
  execute: Action['execute'],
  terms = '',
  type = 'Command'
): Action => ({ name, subtitle, sigil, execute, terms, type })
function choices(s: AppState, onSettings: () => void, onSetup: () => void) {
  const guide = s.following?.key ?? s.activeKey
  const variant = s.following?.variant
  const keys = s.settings.hotkeys
  const commands: Action[] = [
    run(
      'Currency exchange',
      'Type 2 div to ex to check a stack',
      'trade',
      () => openMarket({ mode: 'exchange' }),
      'swap rates bulk calculator ratio currency'
    ),
    run(
      'Price watchlist',
      'All categories and price targets',
      'market',
      () => openMarket({ mode: 'watch' }),
      'favorites starred alerts'
    ),
    ...(guide
      ? [
          run(
            'Skill gems and supports',
            'Current leveling step',
            'socket',
            () => poe2.invoke('openBuildSection', guide, 'skills', variant),
            'skills abilities links leveling sockets'
          ),
          run(
            'Passive tree',
            'Find your next point',
            'tree',
            () => poe2.invoke('openBuildSection', guide, 'tree', variant),
            'passives ascendancy atlas nodes progress skill'
          ),
          run(
            s.pins.some(p=>p.kind==='route') ? 'Unpin passive route' : 'Pin passive route',
            'Show your position and next node on the HUD',
            'tree',
            () => toggleHudPin(s,routePin),
            'route map next point marker minimap hud'
          ),
          run(
            'Equipment',
            'Gear slots, stats and socketed runes',
            'build',
            () => poe2.invoke('openBuildSection', guide, 'gear', variant),
            'my gear armor paperdoll resistance'
          ),
          run(
            'Shopping list',
            'Priorities and missing gems',
            'stash',
            () => poe2.invoke('openBuildSection', guide, 'plan', variant),
            'checklist plan upgrades'
          ),
          run(
            'Build notes',
            'Saved with this guide',
            'guide',
            () => poe2.invoke('openBuildSection', guide, 'notes', variant),
            'journal'
          )
        ]
      : []),
    run(
      'Trade desk',
      'Compare items and review recent checks',
      'trade',
      () => poe2.invoke('ui:tab', 'trade'),
      'compare prices recent trade gear items listings history'
    ),
    run(
      'Pause all overlays',
      'Resume with ' + keys.toggleCodex + ' or the tray',
      'collapse',
      () => poe2.invoke('ui:pause'),
      'hide disable silence pause quiet'
    ),
    run(
      'Setup',
      'Check your game, display and price tools',
      'home',
      onSetup,
      'setup connection status diagnostics geforce now stream link new player start'
    ),
    run(
      'Settings',
      'Shortcuts, HUD, Smart Hover and GeForce NOW',
      'pin',
      onSettings,
      'settings options key keys hotkey hotkeys setup config gfn ocr cloud smart hover scale'
    ),
    run(
      s.fullscreen ? 'Return to dock or window' : 'Fullscreen companion',
      keys.workspace,
      'expand',
      () => poe2.invoke('ui:fullscreen', !s.fullscreen),
      'fullscreen restore'
    ),
    run(
      s.hudOn ? 'Hide HUD pins' : 'Show HUD pins',
      keys.toggleHud,
      'pin',
      () => poe2.invoke('hud:toggle'),
      'pins widgets overlay'
    ),
    run(
      s.settings.hud.locked ? 'Unlock HUD pins' : 'Lock HUD pins',
      s.settings.hud.locked ? 'Move and arrange cards' : 'Let every click reach the game',
      'pin',
      () => poe2.invoke('hud:lock', !s.settings.hud.locked),
      'lock drag move position edit click through'
    ),
    run(
      s.settings.peek ? 'Disable Peek' : 'Enable Peek',
      keys.togglePeek,
      'collapse',
      () => poe2.invoke('settings:patch', { peek: !s.settings.peek }),
      'peek click through'
    ),
    run(
      'Skills companion',
      'Toggle the floating drawer',
      'socket',
      () => poe2.invoke('companion:toggle', 'skills'),
      'supports floating'
    ),
    run(
      'Passive companion',
      'Toggle the next points drawer',
      'tree',
      () => poe2.invoke('companion:toggle', 'passives'),
      'passives floating'
    ),
    ...[...TAB_ORDER, ...TOOL_ORDER].map((tab, i) =>
      run(
        TAB_LABELS[tab],
        i < 9 ? 'Ctrl+' + (i + 1) : 'Toolbox',
        tab,
        () => poe2.invoke('ui:tab', tab),
        tab === 'browse'
          ? 'browse maxroll import guides add build'
          : tab === 'library'
            ? 'saved guides builds planner import'
            : tab === 'journey'
              ? 'campaign rewards zone level'
              : tab === 'stash'
                ? 'bag total value'
                : tab === 'tools'
                  ? 'craft studio anoint emotion regex sekhemas chaos trials runes soul cores omen essence'
                  : '',
        'Open'
      )
    )
  ]
  return commands
}
function hit(item: LookupResult, state: AppState, onInspect: (item: LookupResult) => void): Action {
  const { kind, id, name, guideKey: key } = item
  const variant = key && key === state.following?.key ? state.following.variant : undefined
  const gem = kind === 'skill' || kind === 'support'
  const node = kind === 'notable' || kind === 'keystone'
  return {
    name,
    subtitle: item.subtitle,
    sigil: gem ? 'socket' : node ? 'tree' : 'build',
    result: item,
    type: KIND_LABELS[kind],
    execute: () => {
      if (kind === 'build') return poe2.invoke('library:open', key ?? id, { tab: 'build' })
      if (!key) return onInspect(item)
      if (gem) return poe2.invoke('openBuildSection', key, 'skills', variant, { kind: 'gem', id })
      if (node) return poe2.invoke('openBuildSection', key, 'tree', variant, { kind: 'node', name })
      return poe2.invoke(
        'openBuildSection',
        key,
        'gear',
        variant,
        item.slot ? { kind: 'gear', slot: item.slot } : undefined
      )
    }
  }
}
export function Palette({
  state,
  onClose,
  onSettings,
  onSetup
}: {
  state: AppState
  onClose: () => void
  onSettings: () => void
  onSetup: () => void
}) {
  const [query, setQuery] = useState('')
  const [lookup, setLookup] = useState<{ q: string; items: LookupResult[] }>()
  const [selected, setSelected] = useState<string>()
  const identity = (row: Action) => [row.type, row.result?.guideKey, row.result?.id, row.name].join('|')
  const [info, setInfo] = useState<LookupResult>()
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const q = query.trim()
  const seed = parseExchangeQuery(q)
  const options = choices(state, onSettings, onSetup)
  const currentGuide = state.following?.key ?? state.activeKey
  const entry = state.library.find((e) => e.key === currentGuide)
  const request = JSON.stringify([
    q,
    currentGuide,
    state.following?.variant,
    entry?.variant,
    manualSkillStep(entry, state.following?.variant ?? entry?.variant ?? 0),
    entry?.capturedAt,
    state.character.level,
    state.gameData.updatedAt
  ])
  const local = lookup?.q === request ? lookup.items.map((item) => hit(item, state, setInfo)) : []
  const matched = findCommands(options, q)
  const marketTerm = /^(?:market|price|find currency)\s+(.+)$/i.exec(q)?.[1]
  const direct = seed
    ? [
        run(
          seed.quantity + ' × ' + seed.from + ' → ' + seed.to,
          'Check completed trades, index and whole lots',
          'trade',
          () => openMarket({ mode: 'exchange', seed }),
          '',
          'Exchange'
        )
      ]
    : marketTerm
      ? [
          run(
            'Find ' + marketTerm,
            'Search currency prices',
            'market',
            () => openMarket({ mode: 'prices', type: 'Currency', query: marketTerm }),
            '',
            'Market'
          )
        ]
      : []
  const exact = matched.filter((c) => c.name.toLowerCase() === q.toLowerCase())
  const rows = q
    ? [...direct, ...exact, ...local, ...matched.filter((c) => !exact.includes(c))]
    : [...local.slice(0, 3), ...options]
  const position = Math.max(
    0,
    rows.findIndex((row) => identity(row) === selected)
  )
  useEffect(() => {
    const focus = () => input.current?.focus()
    focus()
    window.addEventListener('focus', focus)
    return () => window.removeEventListener('focus', focus)
  }, [])
  useEffect(() => {
    let active = true
    const timer = setTimeout(
      () => {
        void poe2
          .invoke('lookup', q)
          .then((items) => {
            if (active) setLookup({ q: request, items: items ?? [] })
          })
          .catch(() => {
            if (active) setLookup({ q: request, items: [] })
          })
      },
      q ? 75 : 0
    )
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [request])
  useEffect(() => {
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' })
  }, [position, q])
  const activate = async (row?: Action) => {
    if (!row) return
    setError('')
    try {
      if (row.result?.kind !== 'build' && row.result && !row.result.guideKey) {
        setInfo(row.result)
        return
      }
      const result = row.execute()
      if (result instanceof Promise) await result
      onClose()
    } catch {
      setError('Could not open this result. Try again.')
    }
  }
  const keyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      if (info) setInfo(undefined)
      else onClose()
    } else if (e.key === 'Tab') {
      e.preventDefault()
      if (info) setInfo(undefined)
    } else if (!info && rows.length) {
      if (['ArrowDown', 'ArrowUp', 'PageDown', 'PageUp'].includes(e.key)) {
        e.preventDefault()
        const amount = e.key.startsWith('Page') ? 6 : 1
        setSelected(
          identity(
            rows[(position + (e.key.endsWith('Down') ? amount : -amount) + rows.length * 8) % rows.length]
          )
        )
      } else if (e.key === 'Enter' && !e.repeat) {
        e.preventDefault()
        void activate(rows[position])
      }
    }
  }
  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Search Grimoire"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="palette-box gr-command">
        <div className="palette-input-row">
          <svg
            width="21"
            height="21"
            viewBox="0 0 24 24"
            stroke="currentColor"
            fill="none"
            strokeWidth="1.6"
            aria-hidden
          >
            <circle cx="10" cy="10" r="6.8" />
            <path d="m15 15 6 6" />
          </svg>
          <input
            ref={input}
            role="combobox"
            aria-expanded={!info}
            aria-autocomplete="list"
            aria-controls="commands"
            aria-activedescendant={!info && rows.length ? 'cmd-' + position : undefined}
            aria-label="Search builds and commands"
            className="palette-input"
            placeholder="Gem, passive, command or 2 div to ex"
            value={query}
            onChange={(e) => {
              setInfo(undefined)
              setError('')
              setSelected(undefined)
              setQuery(e.target.value)
            }}
            onKeyDown={keyDown}
          />
          <button className="kbd" onClick={onClose}>
            Esc
          </button>
        </div>
        {info ? (
          <section className="cmd-info">
            <Art icon={info.icon} name={info.name} gear size={57} />
            <div>
              <h3>{info.name}</h3>
              <p>{info.subtitle}</p>
              <p>{info.description}</p>
            </div>
            <button
              className="btn"
              onClick={() => {
                setInfo(undefined)
                input.current?.focus()
              }}
            >
              Back
            </button>
          </section>
        ) : (
          <div id="commands" ref={list} className="palette-results" role="listbox" aria-label="Results">
            {!rows.length && (
              <div className="cmd-empty">
                {lookup?.q === request
                  ? 'No match in this build. Try a shorter name or search for “settings”.'
                  : 'Searching…'}
              </div>
            )}
            {rows.map(({ name, subtitle, result, sigil, type }, i) => {
              const color = result?.rarity
                ? rarityColor(result.rarity)
                : result?.attribute && result.attribute !== 'none'
                  ? attrColor(result.attribute)
                  : undefined
              return (
                <button
                  role="option"
                  aria-selected={position === i}
                  id={'cmd-' + i}
                  key={type + '-' + i + name}
                  type="button"
                  tabIndex={-1}
                  className={'palette-row' + (i === position ? ' selected' : '')}
                  onMouseDown={(e) => e.preventDefault()}
                  onPointerMove={() => setSelected(identity(rows[i]))}
                  onClick={() => void activate(rows[i])}
                >
                  <div className="cmd-mark">
                    {result?.icon ? (
                      <Art
                        gear={result.kind !== 'skill' && result.kind !== 'support'}
                        icon={result.icon}
                        name={name}
                        size={32}
                      />
                    ) : (
                      <Sigil name={sigil} />
                    )}
                  </div>
                  <div className="palette-row-main">
                    <span className="palette-row-name" style={{ color }}>
                      {name}
                    </span>
                    <span className="palette-row-sub">{subtitle}</span>
                  </div>
                  <span className="palette-kind">{type}</span>
                </button>
              )
            })}
          </div>
        )}
        <footer>{error || '↑ ↓ Select · Enter Open · Esc Close'}</footer>
      </div>
    </div>
  )
}
