'use client'

import { useEffect } from 'react'
import { useQueryClient, type QueryClient } from '@tanstack/react-query'
import type { AuthChangeEvent, Session } from '@supabase/supabase-js'
import { createClient } from '@/lib/supabase/client'

// Keep the last identity across workspace route layouts that share the root cache.
const previousUsers = new WeakMap<QueryClient, string | null>()

export function WorkspaceSessionCache() {
  const queryClient = useQueryClient()

  useEffect(() => {
    const { data } = createClient().auth.onAuthStateChange((event: AuthChangeEvent, session: Session | null) => {
      const userId = session?.user.id ?? null
      const previousUserId = previousUsers.get(queryClient)
      if (event === 'SIGNED_OUT' || (previousUserId !== undefined && previousUserId !== userId)) {
        queryClient.clear()
      }
      previousUsers.set(queryClient, userId)
    })
    return () => data.subscription.unsubscribe()
  }, [queryClient])

  return null
}
