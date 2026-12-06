import { useCallback, useState } from 'react'

const KEY = 'riffmaster.routine'

function load(): string | null {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return null
  }
}

/**
 * The routine this device follows instead of today's plan, or null for the
 * plan. Each device keeps its own choice. A routine since deleted is simply
 * not found, and the plan shows instead.
 */
export function useChosenRoutine(): [string | null, (id: string | null) => void] {
  const [id, setId] = useState(load)
  const choose = useCallback((next: string | null) => {
    setId(next)
    try {
      if (next) localStorage.setItem(KEY, next)
      else localStorage.removeItem(KEY)
    } catch {
      // Storage can be unavailable (private browsing); the choice then lasts for this visit only.
    }
  }, [])
  return [id, choose]
}
