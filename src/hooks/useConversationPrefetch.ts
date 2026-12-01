'use client'

import { useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { useQueryClient } from '@tanstack/react-query'
import { messageQueryOptions } from './useMessages'

export function useConversationPrefetch() {
  const router = useRouter()
  const queryClient = useQueryClient()
  return useCallback((href: string) => {
    const match = href.match(/^\/(?:dm|channel)\/([^/?#]+)$/)
    if (!match) return
    router.prefetch(href)
    // Start loading messages alongside the route, rather than after navigation.
    void queryClient.prefetchInfiniteQuery(messageQueryOptions(match[1]))
  }, [router, queryClient])
}
