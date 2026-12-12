import { useEffect, useState } from 'react'
import { parseGoals, type Goals } from '@shared/price-goals'
export function useGoals(league: string) {
  const key = 'grimoire.goals.v1.' + league
  const read = () => {
    try {
      return parseGoals(localStorage.getItem(key))
    } catch {
      return {}
    }
  }
  const [goals, set] = useState<Goals>(read)
  const [temporary, setTemporary] = useState(false)
  useEffect(() => {
    set(read())
    function sync(e: StorageEvent) {
      if (e.key === key || e.key === null) set(read())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [key])
  const save = (next: Goals) => {
    set(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
      setTemporary(false)
    } catch {
      setTemporary(true)
    }
  }
  return { goals, save, temporary }
}
