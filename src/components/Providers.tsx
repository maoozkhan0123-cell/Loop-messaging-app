'use client'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ReactQueryDevtools } from '@tanstack/react-query-devtools'
import { useState } from 'react'
import { PreferencesProvider } from '@/contexts/PreferencesProvider'
import { DesktopUpdateNotice } from '@/components/DesktopUpdateNotice'

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // Reuse fresh data, and catch up on changes missed while a page was closed.
            staleTime: 60 * 1000,
            gcTime: 10 * 60 * 1000, // keep data in cache for 10 min
            refetchOnWindowFocus: true,
            refetchOnMount: true,
            retry: 1,
          },
        },
      })
  )

  return (
    <PreferencesProvider>
      <QueryClientProvider client={queryClient}>
        {children}
        <DesktopUpdateNotice />
        <ReactQueryDevtools initialIsOpen={false} />
      </QueryClientProvider>
    </PreferencesProvider>
  )
}
