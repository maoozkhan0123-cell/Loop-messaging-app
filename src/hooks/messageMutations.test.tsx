import { act, cleanup, renderHook } from '@testing-library/react'
import { QueryClient, QueryClientProvider, type InfiniteData } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useDeleteMessage, useEditMessage } from './useMessages'
import type { Message } from '@/types/database'

const mocks = vi.hoisted(() => ({ rpc: vi.fn() }))
vi.mock('@/lib/supabase/client', () => ({ createClient: () => ({ rpc: mocks.rpc }) }))
let client: QueryClient
const threadKey = ['messages', 'channel', 'root']
const rootKey = ['messages', 'channel', null]
const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>
const thread = () => client.getQueryData<InfiniteData<Message[]>>(threadKey)!.pages[0][0]

beforeEach(() => {
  vi.useFakeTimers()
  mocks.rpc.mockReset().mockResolvedValue({ error: null })
  client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
  client.setQueryData(rootKey, { pages: [[{ id: 'root', body: 'Parent', reply_count: 1 }]], pageParams: [null] })
  client.setQueryData(threadKey, { pages: [[{ id: 'reply', parent_id: 'root', body: 'Before', deleted_at: null, attachments: [{ id: 'file' }] }]], pageParams: [null] })
})
afterEach(() => { cleanup(); client.clear(); vi.clearAllTimers(); vi.useRealTimers() })

describe('confirmed message mutations', () => {
  it('updates an edited thread reply after RPC success without waiting for realtime', async () => {
    const root = client.getQueryData(rootKey)
    const { result } = renderHook(() => useEditMessage(), { wrapper })
    await act(async () => { await result.current.mutateAsync({ channelId: 'channel', messageId: 'reply', body: 'After' }) })
    expect(thread()).toMatchObject({ body: 'After', edited_at: expect.any(String), attachments: [{ id: 'file' }] })
    expect(client.getQueryData(rootKey)).toBe(root)
  })

  it('marks a deleted thread reply after RPC success without waiting for realtime', async () => {
    const { result } = renderHook(() => useDeleteMessage(), { wrapper })
    await act(async () => { await result.current.mutateAsync({ channelId: 'channel', messageId: 'reply' }) })
    expect(thread().deleted_at).toEqual(expect.any(String))
    expect(client.getQueryData<InfiniteData<Message[]>>(rootKey)?.pages[0][0].body).toBe('Parent')
  })

  it('preserves the cached reply when the server rejects the edit', async () => {
    mocks.rpc.mockResolvedValue({ error: { message: 'Permission denied' } })
    const before = client.getQueryData(threadKey)
    const { result } = renderHook(() => useEditMessage(), { wrapper })
    await act(async () => { await expect(result.current.mutateAsync({ channelId: 'channel', messageId: 'reply', body: 'After' })).rejects.toThrow('Permission denied') })
    expect(client.getQueryData(threadKey)).toBe(before)
  })
})
