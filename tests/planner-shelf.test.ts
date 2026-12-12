import { mkdtemp, writeFile, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { it, expect } from 'vitest'
import { listPlans, readPlan } from '../src/main/build/planner-shelf'
it('offers local builds without changing any files and rejects unrelated paths', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'grimoire-shelf-'))
  try {
    const plans = join(dir, 'plans')
    expect(await listPlans(plans)).toEqual([])
    await mkdir(plans)
    await writeFile(join(dir, 'outside.build'), 'external')
    await writeFile(join(plans, 'Archmage.Build'), 'Archmage')
    await writeFile(join(plans, 'notes.txt'), 'no')
    await mkdir(join(plans, 'empty.build'))
    expect(await listPlans(plans)).toEqual(['Archmage.Build'])
    expect(await readPlan(plans, 'Archmage.Build')).toBe('Archmage')
    for (const bad of ['../outside.build', 'notes.txt', 'empty.build', 'C:\\outside.build'])
      await expect(readPlan(plans, bad)).rejects.toThrow()
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
