import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { QueryClient, QueryObserver, type InfiniteData } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useMessages, profileCache, bumpThreadReplyCount, type MessageCursor } from './useMessages'
import { useSearch } from './useSearch'
import { useProjects } from './useProjects'
import { useGlobalNotifications } from './useGlobalNotifications'
import type { Message, Profile } from '@/types/database'

type QueryOptions = { queryKey: unknown[]; queryFn: (context: { pageParam: MessageCursor | null }) => Promise<unknown>; getNextPageParam: (page: Message[]) => MessageCursor | undefined }
type Subscription = {
  name: string
  handlers: Array<{ table: string; callback: (payload: Record<string, unknown>) => void }>
  status?: (status: string) => void
}
const mocks = vi.hoisted(() => ({
  client: null as QueryClient | null,
  queries: [] as QueryOptions[],
  subscriptions: [] as Subscription[],
  from: vi.fn(), rpc: vi.fn(), removeChannel: vi.fn(),
}))
vi.mock('@tanstack/react-query', async (importOriginal) => ({
  ...await importOriginal<typeof import('@tanstack/react-query')>(),
  useQueryClient: () => mocks.client,
  useQuery: (options: QueryOptions) => { mocks.queries.push(options); return {} },
  useInfiniteQuery: (options: QueryOptions) => { mocks.queries.push(options); return {} },
  useMutation: () => ({ mutateAsync: vi.fn() }),
}))
vi.mock('next/navigation', () => ({ usePathname: () => '/channel/c' }))
vi.mock('@/lib/notifications', () => ({ getNotificationPref: () => false }))
vi.mock('@/lib/supabase/client', () => {
  const client = {
    from: mocks.from, rpc: mocks.rpc, removeChannel: mocks.removeChannel,
    channel(name: string) {
      const subscription: Subscription = { name, handlers: [] }
      mocks.subscriptions.push(subscription)
      const channel = {
        on(_event: string, filter: { table: string }, callback: Subscription['handlers'][number]['callback']) {
          subscription.handlers.push({ table: filter.table, callback }); return channel
        },
        subscribe(status?: Subscription['status']) { subscription.status = status; return channel },
      }
      return channel
    },
  }
  return { createClient: () => client }
})

type Result = { data: Record<string, unknown>[] | null; error: { message: string } | null }
function deferred() {
  let resolve!: (result: Result) => void
  const promise = new Promise<Result>((done) => { resolve = done })
  return { promise, resolve }
}
function query(result: Promise<Result> | Result) {
  const chain = {
    select: vi.fn(() => chain), eq: vi.fn(() => chain), is: vi.fn(() => chain),
    order: vi.fn(() => chain), limit: vi.fn(() => chain), lt: vi.fn(() => chain),
    in: vi.fn(() => chain), ilike: vi.fn(() => chain), or: vi.fn(() => chain),
    then: vi.fn((resolve: (value: Result) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve(result).then(resolve, reject)),
  }
  return chain
}
const success = (data: Record<string, unknown>[]): Result => ({ data, error: null })
function options(key: string) { return mocks.queries.find((option) => option.queryKey[0] === key)! }

beforeEach(() => {
  vi.clearAllMocks()
  mocks.client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  mocks.queries.length = 0
  mocks.subscriptions.length = 0
  profileCache.clear()
})
afterEach(() => { cleanup(); mocks.client?.clear(); vi.restoreAllMocks(); vi.useRealTimers() })

describe('independent read concurrency', () => {
  it('loads every message when 51 rows share the timestamp at a page boundary', async () => {
    const timestamp = '2026-12-01T12:00:00.123456+00:00'
    const rows = Array.from({ length: 51 }, (_, i) => ({ id: String(i).padStart(3, '0'), user_id: null, created_at: timestamp })).reverse()
    mocks.from.mockImplementation(() => {
      let filter = ''
      const chain = query(success([]))
      chain.or.mockImplementation((value?: unknown) => { filter = String(value); return chain })
      chain.then.mockImplementation((resolve, reject) => {
        const boundary = /id\.lt\.([^)]*)/.exec(filter)?.[1]
        const data = boundary ? rows.filter((row) => row.id < boundary) : rows
        return Promise.resolve(success(data.slice(0, 50))).then(resolve, reject)
      })
      return chain
    })
    renderHook(() => useMessages('c', 'root'))
    const opts = options('messages')
    const first = await opts.queryFn({ pageParam: null }) as Message[]
    const cursor = opts.getNextPageParam(first)!
    const second = await opts.queryFn({ pageParam: cursor }) as Message[]
    expect(cursor).toEqual({ created_at: timestamp, id: '001' })
    expect(new Set([...first, ...second].map((row) => row.id)).size).toBe(51)
    expect(opts.getNextPageParam(second)).toBeUndefined()
  })

  it('starts profiles and reply counts together while preserving refreshed profiles, counts, and order', async () => {
    const profiles = deferred(), replies = deferred()
    const profileQuery = query(profiles.promise), replyQuery = query(replies.promise)
    const rows = [
      { id: 'new', user_id: 'u', created_at: '2026-12-02' },
      { id: 'old', user_id: 'u', created_at: '2026-12-01' },
    ]
    mocks.from.mockReturnValueOnce(query(success(rows))).mockReturnValueOnce(profileQuery).mockReturnValueOnce(replyQuery)
    profileCache.set('u', { id: 'u', display_name: 'Old name' } as Profile)
    renderHook(() => useMessages('c'))
    const result = options('messages').queryFn({ pageParam: null })
    await waitFor(() => { expect(profileQuery.then).toHaveBeenCalled(); expect(replyQuery.then).toHaveBeenCalled() })
    replies.resolve(success([{ parent_id: 'old' }, { parent_id: 'old' }]))
    profiles.resolve(success([{ id: 'u', display_name: 'New name' }]))
    expect(await result).toMatchObject([
      { id: 'old', reply_count: 2, profiles: { display_name: 'New name' } },
      { id: 'new', reply_count: 0, profiles: { display_name: 'New name' } },
    ])
  })

  it('preserves thread filtering and uses both timestamp and ID for pagination', async () => {
    const messageQuery = query(success([{ id: 'reply', user_id: null }]))
    mocks.from.mockReturnValue(messageQuery)
    renderHook(() => useMessages('c', 'root'))
    expect(await options('messages').queryFn({ pageParam: { created_at: '2026-12-01T00:00:00Z', id: 'boundary' } })).toEqual([{ id: 'reply', user_id: null, profiles: undefined }])
    expect(messageQuery.eq).toHaveBeenCalledWith('parent_id', 'root')
    expect(messageQuery.or).toHaveBeenCalledWith('created_at.lt.2026-12-01T00:00:00Z,and(created_at.eq.2026-12-01T00:00:00Z,id.lt.boundary)')
    expect(messageQuery.order.mock.calls).toEqual([['created_at', { ascending: false }], ['id', { ascending: false }]])
    expect(mocks.from).toHaveBeenCalledTimes(1)
  })

  it('keeps primary message errors visible and avoids hydration after failure', async () => {
    mocks.from.mockReturnValue(query({ data: null, error: { message: 'Access denied' } }))
    renderHook(() => useMessages('c'))
    await expect(options('messages').queryFn({ pageParam: null })).rejects.toThrow('Access denied')
    expect(mocks.from).toHaveBeenCalledTimes(1)
  })

  it.each([false, true])('hydrates search concurrently with legacy fallback=%s', async (fallback) => {
    const rows = [{ id: 'm', channel_id: 'c', user_id: 'u', body: 'Hello' }]
    const channels = deferred(), profiles = deferred()
    const channelQuery = query(channels.promise), profileQuery = query(profiles.promise)
    mocks.rpc.mockResolvedValue(fallback ? { data: null, error: { code: 'PGRST202' } } : success(rows))
    mocks.from.mockImplementation((table: string) => table === 'channels' ? channelQuery : table === 'profiles' ? profileQuery : query(success(rows)))
    renderHook(() => useSearch('Hello'))
    const result = options('search').queryFn({ pageParam: null })
    await waitFor(() => { expect(channelQuery.then).toHaveBeenCalled(); expect(profileQuery.then).toHaveBeenCalled() })
    channels.resolve(success([{ id: 'c', name: 'General', type: 'public' }]))
    profiles.resolve(success([{ id: 'u', display_name: 'User' }]))
    expect(await result).toMatchObject([{ ...rows[0], channels: { name: 'General' }, profiles: { display_name: 'User' } }])
  })

  it('hydrates task assignees and comment counts concurrently without changing task order', async () => {
    const profiles = deferred(), comments = deferred()
    const profileQuery = query(profiles.promise), commentQuery = query(comments.promise)
    mocks.from.mockImplementation((table: string) => table === 'profiles' ? profileQuery : table === 'project_task_comments' ? commentQuery : query(success([
      { id: 'task-1', assignee_id: 'u' }, { id: 'task-2', assignee_id: null },
    ])))
    renderHook(() => useProjects('board'))
    const result = options('project_tasks').queryFn({ pageParam: null })
    await waitFor(() => { expect(profileQuery.then).toHaveBeenCalled(); expect(commentQuery.then).toHaveBeenCalled() })
    profiles.resolve(success([{ id: 'u', display_name: 'User' }]))
    comments.resolve(success([{ task_id: 'task-1' }, { task_id: 'task-1' }]))
    expect(await result).toMatchObject([
      { id: 'task-1', assignee: { id: 'u' }, comments_count: 2 },
      { id: 'task-2', assignee: undefined, comments_count: 0 },
    ])
  })
})

describe('realtime refresh behavior', () => {
  it('reconciles a cached conversation on the first subscription after reopening', () => {
    mocks.client!.setQueryData(['messages', 'c', null], { pages: [[{ id: 'stale', body: 'Before edit' }]], pageParams: [null] })
    const invalidate = vi.spyOn(mocks.client!, 'invalidateQueries')
    renderHook(() => useMessages('c'))
    mocks.subscriptions[0].status?.('SUBSCRIBED')
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['messages', 'c', null], exact: true }, { cancelRefetch: false })
  })

  it('receives own messages from another device and preserves hydrated data on duplicate echoes', () => {
    const key = ['messages', 'c', null]
    mocks.client!.setQueryData(key, { pages: [[]], pageParams: [null] })
    profileCache.set('me', { id: 'me', display_name: 'Me' } as Profile)
    renderHook(() => useGlobalNotifications('me', ['c']))
    const receive = mocks.subscriptions[0].handlers[0].callback
    const row = { id: 'own', channel_id: 'c', user_id: 'me' }
    receive({ new: row })
    expect(mocks.client!.getQueryData<InfiniteData<Message[]>>(key)?.pages[0]).toMatchObject([{ id: 'own', profiles: { display_name: 'Me' } }])
    mocks.client!.setQueryData(key, { pages: [[{ ...row, attachments: [{ id: 'file' }], reactions: [{ emoji: 'like' }] }]], pageParams: [null] })
    receive({ new: row })
    expect(mocks.client!.getQueryData<InfiniteData<Message[]>>(key)?.pages[0]).toMatchObject([{ id: 'own', attachments: [{ id: 'file' }], reactions: [{ emoji: 'like' }] }])
  })

  it('counts one reply across repeated events and the composer response, then reconciles the DB count', async () => {
    vi.useFakeTimers()
    const rootKey = ['messages', 'c', null], threadKey = ['messages', 'c', 'root']
    mocks.client!.setQueryData(rootKey, { pages: [[{ id: 'root', reply_count: 0 }]], pageParams: [null] })
    mocks.client!.setQueryData(threadKey, { pages: [[]], pageParams: [null] })
    mocks.from.mockReturnValue(query({ data: null, error: null, count: 1 } as Result))
    profileCache.set('me', { id: 'me' } as Profile)
    renderHook(() => useGlobalNotifications('me', ['c']))
    const receive = mocks.subscriptions[0].handlers[0].callback
    const payload = { new: { id: 'reply', channel_id: 'c', parent_id: 'root', user_id: 'me' } }
    receive(payload)
    receive(payload)
    bumpThreadReplyCount(mocks.client!, 'c', 'root', 'reply')
    expect(mocks.client!.getQueryData<InfiniteData<Message[]>>(rootKey)?.pages[0][0].reply_count).toBe(1)
    expect(mocks.client!.getQueryData<InfiniteData<Message[]>>(threadKey)?.pages[0]).toHaveLength(1)
    await act(async () => vi.advanceTimersByTime(100))
    expect(mocks.from).toHaveBeenCalledTimes(1)
    expect(mocks.client!.getQueryData<InfiniteData<Message[]>>(rootKey)?.pages[0][0].reply_count).toBe(1)
  })

  it('corrects a reply already included in history and refreshes its summary after deletion', async () => {
    vi.useFakeTimers()
    const key = ['messages', 'c', null]
    mocks.client!.setQueryData(key, { pages: [[{ id: 'root', reply_count: 1 }]], pageParams: [null] })
    mocks.from.mockReturnValueOnce(query({ data: null, error: null, count: 1 } as Result))
      .mockReturnValueOnce(query({ data: null, error: null, count: 0 } as Result))
    bumpThreadReplyCount(mocks.client!, 'c', 'root', 'already-in-history')
    await act(async () => vi.advanceTimersByTime(100))
    expect(mocks.client!.getQueryData<InfiniteData<Message[]>>(key)?.pages[0][0].reply_count).toBe(1)
    renderHook(() => useMessages('c'))
    mocks.subscriptions[0].handlers.find((handler) => handler.table === 'messages')!.callback({
      new: { id: 'already-in-history', channel_id: 'c', parent_id: 'root', deleted_at: '2026-12-07T00:00:00Z' },
    })
    await act(async () => vi.advanceTimersByTime(100))
    expect(mocks.client!.getQueryData<InfiniteData<Message[]>>(key)?.pages[0][0].reply_count).toBe(0)
  })

  it('starts a new unread read after a request that was already running when the message arrived', async () => {
    vi.useFakeTimers()
    let finish!: (count: number) => void
    const read = vi.fn().mockImplementationOnce(() => new Promise<number>((resolve) => { finish = resolve })).mockResolvedValue(1)
    mocks.client!.setQueryData(['channels'], 0)
    const observer = new QueryObserver(mocks.client!, { queryKey: ['channels'], queryFn: read })
    const unsubscribe = observer.subscribe(() => {})
    profileCache.set('other', { id: 'other' } as Profile)
    renderHook(() => useGlobalNotifications('me', ['c']))
    mocks.subscriptions[0].handlers[0].callback({ new: { id: 'new', channel_id: 'c', user_id: 'other' } })
    await act(async () => vi.advanceTimersByTime(100))
    expect(read).toHaveBeenCalledTimes(1)
    await act(async () => finish(0))
    expect(read).toHaveBeenCalledTimes(2)
    expect(mocks.client!.getQueryData(['channels'])).toBe(1)
    unsubscribe()
  })

  it('refreshes only the subscribed conversation on rejoin, without restarting the initial read', () => {
    const invalidate = vi.spyOn(mocks.client!, 'invalidateQueries')
    const view = renderHook(() => useMessages('c', 'root'))
    const sub = mocks.subscriptions[0]
    sub.status?.('SUBSCRIBED')
    expect(invalidate).not.toHaveBeenCalled()
    sub.status?.('CHANNEL_ERROR')
    sub.status?.('SUBSCRIBED')
    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: ['messages', 'c', 'root'], exact: true }, { cancelRefetch: false })
    view.unmount()
    expect(mocks.removeChannel).toHaveBeenCalledTimes(1)
  })

  it('uses DELETE old data even when new is an empty object and updates a root reaction once', () => {
    const key = ['messages', 'c', null]
    const reaction = { message_id: 'm', user_id: 'u', emoji: 'like' }
    mocks.client!.setQueryData(key, { pages: [[{ id: 'm', reactions: [reaction] }]], pageParams: [null] })
    renderHook(() => useMessages('c'))
    const write = vi.spyOn(mocks.client!, 'setQueryData')
    mocks.subscriptions[0].handlers.find((handler) => handler.table === 'reactions')!.callback({ eventType: 'DELETE', new: {}, old: reaction })
    expect(write).toHaveBeenCalledTimes(1)
    expect(mocks.client!.getQueryData<InfiniteData<Message[]>>(key)?.pages[0][0].reactions).toEqual([])
  })

  it('appends a burst immediately but batches channel refreshes into fixed windows', async () => {
    vi.useFakeTimers()
    const key = ['messages', 'c', null]
    mocks.client!.setQueryData(key, { pages: [[]], pageParams: [null] })
    profileCache.set('other', { id: 'other' } as Profile)
    const invalidate = vi.spyOn(mocks.client!, 'invalidateQueries')
    const view = renderHook(() => useGlobalNotifications('me', ['c']))
    const receive = mocks.subscriptions[0].handlers[0].callback
    for (let i = 0; i < 20; i++) receive({ new: { id: `m-${i}`, channel_id: 'c', user_id: 'other' } })
    expect(mocks.client!.getQueryData<InfiniteData<Message[]>>(key)?.pages[0]).toHaveLength(20)
    expect(invalidate).not.toHaveBeenCalled()
    await act(async () => vi.advanceTimersByTime(100))
    expect(invalidate).toHaveBeenCalledTimes(1)
    receive({ new: { id: 'next', channel_id: 'c', user_id: 'other' } })
    await act(async () => vi.advanceTimersByTime(100))
    expect(invalidate).toHaveBeenCalledTimes(2)
    // Cleanup flushes the last scheduled refresh and cancels its timer.
    receive({ new: { id: 'last', channel_id: 'c', user_id: 'other' } })
    view.unmount()
    expect(invalidate).toHaveBeenCalledTimes(3)
    act(() => vi.advanceTimersByTime(100))
    expect(invalidate).toHaveBeenCalledTimes(3)
  })

  it('finishes a slow unread refresh before reconciling messages received during it', async () => {
    vi.useFakeTimers()
    let finish!: () => void
    const inFlight = new Promise<void>((resolve) => { finish = resolve })
    const invalidate = vi.spyOn(mocks.client!, 'invalidateQueries').mockReturnValueOnce(inFlight)
    profileCache.set('other', { id: 'other' } as Profile)
    renderHook(() => useGlobalNotifications('me', ['c']))
    const receive = mocks.subscriptions[0].handlers[0].callback
    receive({ new: { id: 'first', channel_id: 'c', user_id: 'other' } })
    await act(async () => vi.advanceTimersByTime(100))
    receive({ new: { id: 'second', channel_id: 'c', user_id: 'other' } })
    await act(async () => vi.advanceTimersByTime(1000))
    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ queryKey: ['channels'] }, { cancelRefetch: false })
    await act(async () => finish())
    await act(async () => vi.advanceTimersByTime(100))
    expect(invalidate).toHaveBeenCalledTimes(2)
  })
})
