import type { User } from '@supabase/supabase-js'
import { useCallback, useEffect, useState } from 'react'
import { ensureMyDisplayName, saveMyDisplayName, type SaveDisplayNameResult } from './api'

export type DisplayNameState =
  | { phase: 'loading' }
  | { phase: 'error' }
  | { phase: 'ready'; displayName: string | null }

/**
 * The signed-in account's display name, with save. Loading also runs the
 * sign-in safety net, so a name chosen at sign-up is applied even if this
 * page is the first thing to read it.
 */
export function useMyDisplayName(user: Pick<User, 'id' | 'user_metadata'> | null) {
  const [state, setState] = useState<DisplayNameState>({ phase: 'loading' })
  const userId = user?.id ?? null
  const metadata = user?.user_metadata

  const load = useCallback(async () => {
    if (!userId) return
    setState({ phase: 'loading' })
    try {
      setState({ phase: 'ready', displayName: await ensureMyDisplayName({ id: userId, user_metadata: metadata }) })
    } catch {
      setState({ phase: 'error' })
    }
  }, [userId, metadata])

  useEffect(() => {
    // Deliberate fetch-on-mount (see HackathonsPage).
    // oxlint-disable-next-line react/set-state-in-effect
    void load()
  }, [load])

  const save = useCallback(
    async (raw: string): Promise<SaveDisplayNameResult> => {
      if (!userId) return { ok: false, message: 'Your session has expired. Sign in and try again.' }
      const result = await saveMyDisplayName(userId, raw)
      if (result.ok) setState({ phase: 'ready', displayName: result.displayName })
      return result
    },
    [userId],
  )

  return { state, save, reload: () => void load() }
}
