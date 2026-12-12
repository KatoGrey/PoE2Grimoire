import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, expect, it, vi } from 'vitest'
import { BackupPanel, BackupReview, collectBackupRecords, restoreBackup } from '@r/components/BackupPanel'
import { poe2 } from '@r/lib/bridge'
import type { RestoreChoices, RestorePreview } from '@shared/portable-data'

vi.mock('@r/lib/bridge', () => ({ poe2: { invoke: vi.fn() } }))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

const preview: RestorePreview = {
  token: 'internal-id', exportedAt: '2026-08-03T15:00:00Z',
  titles: ['Lightning <Arrow>', 'Armour Break'], duplicates: 3, skipped: 1, pins: 2, records: 4,
  character: { name: 'Exile', level: 72, items: 9 }, appearance: true
}
const choices: RestoreChoices = { builds: true, pins: true, records: true, character: false, appearance: false }
const review = (source: RestorePreview, busy = false) => renderToStaticMarkup(
  h(BackupReview, { preview: source, busy, onCancel: vi.fn(), onRestore: vi.fn() })
)
const journey = 'journey:v1:build:one'
const targets = 'grimoire.trade.targets.v1'

it('explains the private export and opens no dialogs before a click', () => {
  const html = renderToStaticMarkup(h(BackupPanel))
  expect(html).toMatch(/private/i)
  expect(html).toMatch(/notes and (?:saved )?gear/i)
  expect(html).toContain('Export backup')
  expect(html).toContain('Import backup')
  expect(poe2.invoke).not.toHaveBeenCalled()
})

it('previews what will be added and keeps both replacement choices opt-in', () => {
  const html = review(preview)
  expect(html).toContain('Lightning &lt;Arrow&gt;')
  expect(html).toContain('3 duplicates')
  expect(html).toContain('1 skipped')
  expect(html).toContain('Exile')
  expect(html).toContain('72')
  expect(html).toContain('9 items')
  expect(html).toContain('My Gear')
  expect(html).not.toContain(preview.token)
  const inputs = html.match(/<input[^>]+>/g) ?? []
  expect(inputs).toHaveLength(5)
  for (const [name, selected] of Object.entries(choices)) {
    const input = inputs.find((tag) => tag.includes('name="' + name + '"'))
    expect(input).toBeDefined()
    expect(input?.includes('checked=')).toBe(selected)
  }
  expect(poe2.invoke).not.toHaveBeenCalled()
})

it('leaves a character-only import disabled until selected and locks actions during restore', () => {
  const only = review({ ...preview, titles: [], pins: 0, records: 0, appearance: false, exportedAt: 'invalid' })
  expect(only).not.toContain('Invalid Date')
  expect(only).not.toContain('checked=""')
  expect(only).toMatch(/<button[^>]*disabled[^>]*>Restore selected/)
  expect(review(preview, true)).toContain('Restoring')
})

it('shows an empty preview without offering a write when a backup only contains duplicates', () => {
  const html = review({ ...preview, titles: [], pins: 0, records: 0, character: undefined, appearance: false })
  expect(html).toContain('Nothing new to restore')
  expect(html).toContain('Close')
  expect(html).not.toContain('Restore selected')
})

it('never reads unrelated keys and drops damaged data before export', () => {
  const keys = ['unrelated', journey, targets]
  const getItem = vi.fn((key: string) => key === journey ? '["act1","act1",false]' : 'malformed')
  expect(collectBackupRecords({ length: keys.length, key: i => keys[i], getItem }))
    .toEqual({ [journey]: '["act1"]' })
  expect(getItem).not.toHaveBeenCalledWith('unrelated')
})

it('merges Journey, preserves existing records, reports partial failures and notifies only changed keys', async () => {
  const store = new Map([[journey, '["start"]'], [targets, 'keep me']])
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (key.includes('unlinked')) throw Error('Storage full')
      store.set(key, value)
    }
  })
  const dispatchEvent = vi.fn()
  vi.stubGlobal('window', { dispatchEvent })
  vi.stubGlobal('StorageEvent', class {
    constructor(public type: string, data: StorageEventInit) { Object.assign(this, data) }
  })
  vi.mocked(poe2.invoke).mockResolvedValue({
    ok: true, message: 'Added two builds.',
    records: { [targets]: '[]', [journey]: '["reward"]', 'journey:v1:unlinked': '["reward"]' }
  })
  const result = await restoreBackup(preview.token, choices)
  expect(poe2.invoke).toHaveBeenCalledWith('library:restore', preview.token, choices)
  expect(store.get(journey)).toBe('["start","reward"]')
  expect(store.get(targets)).toBe('keep me')
  expect(dispatchEvent).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    type: 'storage', key: journey, newValue: store.get(journey)
  }))
  expect(result.text).toContain('Added two builds.')
  expect(result.text).toContain('1 saved')
  expect(result.text).toContain('1 kept')
  expect(result.text).toContain('1 failed')
  expect(result.problem).toBe(true)
})

it('ignores unselected progress, and never shows a raw error path on failed restore', async () => {
  const setItem = vi.fn()
  vi.stubGlobal('localStorage', { getItem: () => null, setItem })
  vi.mocked(poe2.invoke)
    .mockResolvedValueOnce({ ok: true, message: 'Added two builds.', records: { [targets]: '[]' } })
    .mockResolvedValueOnce({ ok: false, error: 'EACCES on C:\\private\\example.json' })
  await restoreBackup(preview.token, { ...choices, records: false })
  const result = await restoreBackup(preview.token, choices)
  expect(setItem).not.toHaveBeenCalled()
  expect(result.problem).toBe(true)
  expect(result.text).not.toMatch(/EACCES|private|example/)
})

it('reports a blocked local save separately from a completed library restore', async () => {
  vi.stubGlobal('localStorage', { getItem() { throw Error('Access denied') } })
  vi.mocked(poe2.invoke).mockResolvedValue({
    ok: true, message: '2 new builds', records: { [journey]: '["reward"]' }
  })
  const result = await restoreBackup(preview.token, choices)
  expect(result.text).toContain('2 new builds. Progress and lists')
  expect(result.text).toContain('1 failed')
  expect(result.problem).toBe(true)
})

it('releases the preview if the restore request cannot reach the app', async () => {
  vi.mocked(poe2.invoke).mockRejectedValueOnce(Error('Private internal error')).mockResolvedValueOnce(undefined)
  const result = await restoreBackup(preview.token, choices)
  expect(poe2.invoke).toHaveBeenLastCalledWith('library:cancelRestore', preview.token)
  expect(result.problem).toBe(true)
  expect(result.text).not.toContain('Private')
})
