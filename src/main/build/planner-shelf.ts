import { readdir, lstat, readFile } from 'node:fs/promises'
import { join } from 'node:path'

export async function listPlans(directory: string): Promise<string[]> {
  try {
    const entries = await readdir(directory, { withFileTypes: true })
    return entries
      .filter((e) => e.isFile() && /\.build$/i.test(e.name))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b))
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw new Error('Could not open the BuildPlanner folder. Choose a .build file manually.')
  }
}
export async function readPlan(directory: string, filename: string) {
  if (
    typeof filename !== 'string' ||
    /[\\/:]/.test(filename) ||
    !(await listPlans(directory)).includes(filename)
  )
    throw new Error('Choose a listed .build file.')
  const path = join(directory, filename)
  const info = await lstat(path)
  if (!info.isFile() || info.size > 2 * 1024 * 1024) throw new Error('Choose a .build file under 2 MiB.')
  return readFile(path, 'utf8')
}
