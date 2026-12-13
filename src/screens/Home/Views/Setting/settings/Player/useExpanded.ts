import { useCallback, useState } from 'react'

export type UseExpandedResult = [boolean, (next: boolean | ((prev: boolean) => boolean)) => void]

export const useExpanded = (_key: string, initial = false): UseExpandedResult => {
  const [expanded, setExpanded] = useState(initial)
  const set = useCallback((next: boolean | ((prev: boolean) => boolean)) => {
    setExpanded(next)
  }, [])
  return [expanded, set]
}
