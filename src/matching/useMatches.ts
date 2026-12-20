import { useCallback, useEffect, useState } from 'react'
import { loadMatches } from './api'
import type { MatchesResponse } from './types'

const UNEXPECTED = 'Something went wrong. Please try again.'

export type MatchesState =
  | { phase: 'loading' }
  | { phase: 'error'; message: string }
  | { phase: 'ready'; data: MatchesResponse }

/** Loads the participant's matches for one hackathon, with a reload for Try again. */
export function useMatches(slug: string | undefined): { state: MatchesState; reload: () => void } {
  const [state, setState] = useState<MatchesState>({ phase: 'loading' })

  const load = useCallback(async () => {
    if (!slug) {
      setState({ phase: 'error', message: 'Matching isn’t available for this hackathon.' })
      return
    }
    setState({ phase: 'loading' })
    try {
      const result = await loadMatches(slug)
      setState(result.ok ? { phase: 'ready', data: result.data } : { phase: 'error', message: result.message })
    } catch {
      // Never leave the page stuck on loading.
      setState({ phase: 'error', message: UNEXPECTED })
    }
  }, [slug])

  useEffect(() => {
    // Deliberate fetch-on-mount (see HackathonsPage).
    // oxlint-disable-next-line react/set-state-in-effect
    void load()
  }, [load])

  return { state, reload: () => void load() }
}
