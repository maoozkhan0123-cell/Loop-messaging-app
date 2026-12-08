import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { messageQueryOptions, profileCache, useMessages } from './useMessages'

const mocks = vi.hoisted(() => ({ base: vi.fn(), profiles: vi.fn(), replies: vi.fn(), status: null as null | ((status: string) => void) }))
vi.mock('@/lib/supabase/client', () => {
  const subscription = { on: () => subscription, subscribe: (callback: (status: string) => void) => { mocks.status = callback; return subscription } }
  const client = {
    channel: () => subscription,
    removeChannel: vi.fn(),
    from: (table: string) => ({
      select: (fields: string) => {
        if (table === 'profiles') return { in: mocks.profiles }
        if (fields === 'parent_id') return { in: () => ({ is: mocks.replies }) }
        const query = {
          eq: () => query, order: () => query, limit: () => query, is: () => query, lt: () => query,
          then: (resolve: (value: unknown) => void, reject: (reason: unknown) => void) => mocks.base().then(resolve, reject),
        }
        return query
      },
    }),
  }
  return { createClient: () => client }
})

const raw = [{ id: 'message-1', user_id: 'user-1', channel_id: 'channel-1', body: 'Hello' }]

describe('conversation loading performance', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    profileCache.clear()
    mocks.status = null
    mocks.base.mockResolvedValue({ data: raw, error: null })
    mocks.profiles.mockResolvedValue({ data: [{ id: 'user-1', display_name: 'Sara' }] })
    mocks.replies.mockResolvedValue({ data: [{ parent_id: 'message-1' }] })
  })
  afterEach(cleanup)

  it('starts profile hydration and reply counts together instead of waiting for profiles first', async () => {
    let resolveProfiles!: (value: unknown) => void
    mocks.profiles.mockReturnValue(new Promise((resolve) => { resolveProfiles = resolve }))
    const client = new QueryClient()
    const loading = client.fetchInfiniteQuery(messageQueryOptions('channel-1'))
    await waitFor(() => expect(mocks.profiles).toHaveBeenCalledTimes(1))
    expect(mocks.replies).toHaveBeenCalledTimes(1)
    resolveProfiles({ data: [{ id: 'user-1', display_name: 'Sara' }] })
    const data = await loading
    expect(data.pages[0][0]).toMatchObject({ id: 'message-1', reply_count: 1, profiles: { display_name: 'Sara' } })
    client.clear()
  })

  it('refreshes cached profiles when fetching history so renamed teammates are current', async () => {
    profileCache.set('user-1', { id: 'user-1', display_name: 'Cached Sara' } as Parameters<typeof profileCache.set>[1])
    const client = new QueryClient()
    const data = await client.fetchInfiniteQuery(messageQueryOptions('channel-1'))
    expect(mocks.profiles).toHaveBeenCalledOnce()
    expect(data.pages[0][0].profiles?.display_name).toBe('Sara')
    client.clear()
  })

  it('uses the prefetched message page when the conversation opens', async () => {
    const client = new QueryClient()
    await client.prefetchInfiniteQuery(messageQueryOptions('channel-1'))
    const data = await client.fetchInfiniteQuery(messageQueryOptions('channel-1'))
    expect(data.pages[0][0].id).toBe('message-1')
    expect(mocks.base).toHaveBeenCalledTimes(1)
    client.clear()
  })

  it('avoids fetching the same messages twice on initial subscription and still refreshes on reconnect', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
    const { result, unmount } = renderHook(() => useMessages('channel-1'), { wrapper })
    await waitFor(() => expect(result.current.isSuccess).toBe(true))
    await act(async () => mocks.status?.('SUBSCRIBED'))
    expect(mocks.base).toHaveBeenCalledTimes(1)
    await act(async () => mocks.status?.('SUBSCRIBED'))
    await waitFor(() => expect(mocks.base).toHaveBeenCalledTimes(2))
    unmount()
    client.clear()
  })

  it('resynchronizes cached conversations in the background when they are reopened', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    await client.prefetchInfiniteQuery(messageQueryOptions('channel-1'))
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
    const { result, unmount } = renderHook(() => useMessages('channel-1'), { wrapper })
    expect(result.current.data?.pages[0][0].id).toBe('message-1')
    expect(mocks.base).toHaveBeenCalledTimes(1)
    await act(async () => mocks.status?.('SUBSCRIBED'))
    await waitFor(() => expect(mocks.base).toHaveBeenCalledTimes(2))
    unmount()
    client.clear()
  })
})
