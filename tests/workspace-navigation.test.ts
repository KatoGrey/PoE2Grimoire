import { describe, it, expect } from 'vitest'
import { destinations, workspaceAt, craftSelection } from '../src/shared/workspace-navigation'
import { TAB_LABELS, tabForDigit } from '../src/shared/tabs'
import type { BubblePayload } from '../src/shared/poe2-types'

describe('workspace entry points', () => {
  it('routes every existing tab exactly once without breaking old hotkeys', () => {
    expect(destinations.map(x => x.label)).toEqual(['Home', 'Build', 'Economy', 'Tools', 'Library'])
    expect(destinations.flatMap(x => x.tabs).sort()).toEqual(Object.keys(TAB_LABELS).sort())
    expect(workspaceAt(tabForDigit('3')!).label).toBe('Build')
    expect(workspaceAt('stash').label).toBe('Economy')
    expect(workspaceAt('journey').label).toBe('Home')
    expect(workspaceAt('browse').label).toBe('Library')
  })
  it('hands only an explicit equipment check to the workbench', () => {
    const copied = {source:'paste',id:'a',kind:'inlay',copied:{kind:'equipment'}} as unknown as Extract<BubblePayload, {kind:'inlay'}>
    const newer = {source:'ctrl-c',id:'b',kind:'equipment'} as unknown as BubblePayload
    expect(craftSelection('a', newer, [newer,copied])).toBe(copied)
    expect(craftSelection('b', newer, [copied])).toBe(newer)
    expect(craftSelection('unknown', newer, [copied])).toBeUndefined()
    expect(craftSelection('a', undefined, [{...copied,source:'hover'}])).toBeUndefined()
    expect(craftSelection('a', undefined, [{...copied,copied:undefined}])).toBeUndefined()
  })
})
