import { QueryClient, type InfiniteData } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appendAttachment, appendMessage, applyReaction, bumpThreadReplyCount } from './useMessages'
import type { Message } from '@/types/database'

beforeEach(() => vi.useFakeTimers())
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers() })

describe('message cache routing', () => {
  it('appends to the newest page and preserves the older pagination cursor', () => {
    const client = new QueryClient()
    const key = ['messages', 'channel-a', null]
    const recent = { id: 'recent', created_at: '2026-12-02' } as Message
    const older = { id: 'older', created_at: '2026-12-01' } as Message
    const latest = { id: 'latest', created_at: '2026-12-03' } as Message
    client.setQueryData(key, { pages: [[recent], [older]], pageParams: [null, recent.created_at] })
    appendMessage(client, 'channel-a', null, latest)
    const result = client.getQueryData<InfiniteData<Message[]>>(key)!
    expect(result.pages).toEqual([[recent, latest], [older]])
    expect(result.pageParams).toEqual([null, recent.created_at])
    appendMessage(client, 'channel-a', null, older)
    expect(client.getQueryData(key)).toBe(result)
  })

  it('does not create a partial history cache for an unopened conversation', () => {
    const client = new QueryClient()
    appendMessage(client, 'channel-a', null, { id: 'new' } as Message)
    expect(client.getQueryData(['messages', 'channel-a', null])).toBeUndefined()
  })

  it('routes thread reactions separately and removes only the matching reaction', () => {
    const client = new QueryClient()
    const rootKey = ['messages', 'channel-a', null]
    const threadKey = ['messages', 'channel-a', 'root']
    const reaction = { message_id: 'reply', user_id: 'user-a', emoji: 'like' }
    const other = { ...reaction, user_id: 'user-b' }
    client.setQueryData(rootKey, { pages: [[{ id: 'root', reactions: [] }]], pageParams: [null] })
    client.setQueryData(threadKey, { pages: [[{ id: 'reply', reactions: [other] }]], pageParams: [null] })
    const root = client.getQueryData(rootKey)
    applyReaction(client, 'channel-a', reaction, 'INSERT')
    applyReaction(client, 'channel-a', reaction, 'INSERT')
    expect(client.getQueryData<InfiniteData<Message[]>>(threadKey)?.pages[0][0].reactions).toEqual([other, reaction])
    applyReaction(client, 'channel-a', reaction, 'DELETE')
    expect(client.getQueryData<InfiniteData<Message[]>>(threadKey)?.pages[0][0].reactions).toEqual([other])
    expect(client.getQueryData(rootKey)).toBe(root)
  })

  it('adds thread attachments to the reply cache without changing the main conversation', () => {
    const client = new QueryClient()
    const root = { id: 'root-1', channel_id: 'channel-a', attachments: [] } as unknown as Message
    const reply = { id: 'reply-1', channel_id: 'channel-a', parent_id: 'root-1', attachments: [] } as unknown as Message
    client.setQueryData<InfiniteData<Message[]>>(['messages', 'channel-a', null], { pages: [[root]], pageParams: [null] })
    client.setQueryData<InfiniteData<Message[]>>(['messages', 'channel-a', 'root-1'], { pages: [[reply]], pageParams: [null] })
    const attachment = { id: 'attachment-1', message_id: 'reply-1', file_name: 'report.pdf' }

    appendAttachment(client, 'channel-a', attachment)
    appendAttachment(client, 'channel-a', attachment)

    expect(client.getQueryData<InfiniteData<Message[]>>(['messages', 'channel-a', 'root-1'])?.pages[0][0].attachments).toEqual([attachment])
    expect(client.getQueryData<InfiniteData<Message[]>>(['messages', 'channel-a', null])?.pages[0][0].attachments).toEqual([])
  })

  it('still adds top-level attachments to the main conversation', () => {
    const client = new QueryClient()
    const root = { id: 'root-1', channel_id: 'channel-a', attachments: [] } as unknown as Message
    client.setQueryData<InfiniteData<Message[]>>(['messages', 'channel-a', null], { pages: [[root]], pageParams: [null] })
    const attachment = { id: 'attachment-1', message_id: 'root-1', file_name: 'report.pdf' }
    appendAttachment(client, 'channel-a', attachment)
    expect(client.getQueryData<InfiniteData<Message[]>>(['messages', 'channel-a', null])?.pages[0][0].attachments).toEqual([attachment])
  })

  it('increments the root summary without inserting a thread reply into the channel feed', () => {
    const client = new QueryClient()
    const root = { id: 'root-1', channel_id: 'channel-a', reply_count: 0 } as Message
    client.setQueryData<InfiniteData<Message[]>>(['messages', 'channel-a', null], { pages: [[root]], pageParams: [null] })

    bumpThreadReplyCount(client, 'channel-a', 'root-1', 'reply-1')
    bumpThreadReplyCount(client, 'channel-a', 'root-1', 'reply-1')

    const cache = client.getQueryData<InfiniteData<Message[]>>(['messages', 'channel-a', null])
    expect(cache?.pages.flat()).toHaveLength(1)
    expect(cache?.pages[0][0].id).toBe('root-1')
    expect(cache?.pages[0][0].reply_count).toBe(1)
  })

  it('does not touch another channel cache', () => {
    const client = new QueryClient()
    const other = { id: 'root-2', channel_id: 'channel-b', reply_count: 2 } as Message
    client.setQueryData<InfiniteData<Message[]>>(['messages', 'channel-b', null], { pages: [[other]], pageParams: [null] })
    bumpThreadReplyCount(client, 'channel-a', 'root-2', 'reply-2')
    expect(client.getQueryData<InfiniteData<Message[]>>(['messages', 'channel-b', null])?.pages[0][0].reply_count).toBe(2)
  })
})
