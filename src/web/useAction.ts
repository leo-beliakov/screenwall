import { useCallback, useState } from 'react'

/** Runs a change and keeps the reason it failed, if it did, to show beside it. */
export function useAction(): [string | null, (action: () => Promise<void>) => void] {
  const [problem, setProblem] = useState<string | null>(null)
  const runAction = useCallback((action: () => Promise<void>) => {
    setProblem(null)
    action().catch((error) => setProblem(describeProblem(error)))
  }, [])
  return [problem, runAction]
}

/** Why a change failed, as the server said it, or a plain line when it said nothing. */
export function describeProblem(error: unknown): string {
  return error instanceof Error ? error.message : 'That didn’t work.'
}
