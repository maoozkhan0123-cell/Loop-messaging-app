import type { QueryClient, QueryFilters } from '@tanstack/react-query'

// An invalidation with cancelRefetch:false can reuse a read that started BEFORE
// the event. Wait for that read, then start a read that can include the event.
export async function refreshAfterCurrentFetch(client: QueryClient, filters: QueryFilters) {
  const pending = client.getQueryCache().findAll(filters)
    .filter((query) => query.state.fetchStatus === 'fetching')
    .map((query) => query.promise)
  if (pending.length) await Promise.allSettled(pending)
  await client.invalidateQueries(filters, { cancelRefetch: false })
}
