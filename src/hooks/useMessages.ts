'use client'

import { infiniteQueryOptions, useInfiniteQuery, useMutation, useQueryClient, InfiniteData } from '@tanstack/react-query'
import { createClient } from '@/lib/supabase/client'
import { useEffect } from 'react'
import type { Message, Reaction, Attachment, Profile } from '@/types/database'


const PAGE_SIZE = 50

// ─── Cache helpers ────────────────────────────────────────────────────────────
// All of these update the TanStack Query cache IN MEMORY — zero network round-trip.
// This is the WhatsApp/Slack approach: treat local cache as source of truth,
// apply surgical diffs, never re-fetch unless something is truly unknown.

type MsgCache = InfiniteData<Message[]>

export function patchCache(
  qc: ReturnType<typeof useQueryClient>,
  key: readonly unknown[],
  fn: (pages: Message[][]) => Message[][]
) {
  qc.setQueryData<MsgCache>(key, (old) => {
    if (!old) return old
    const newPages = fn(old.pages)
    return { ...old, pages: newPages }
  })
}

function patchChannelMessages(qc: ReturnType<typeof useQueryClient>, channelId: string, fn: (pages: Message[][]) => Message[][]) {
  for (const [key] of qc.getQueriesData<MsgCache>({ queryKey: ['messages', channelId] })) patchCache(qc, key, fn)
}

// O(n) append — never re-fetches all pages
export function appendMessage(qc: ReturnType<typeof useQueryClient>, channelId: string, parentId: string | null, msg: Message) {
  const key = ['messages', channelId, parentId]
  patchCache(qc, key, (pages) => {
    const allIds = new Set(pages.flatMap((p) => p.map((m) => m.id)))
    if (allIds.has(msg.id)) return pages // dedup
    const next = [...pages]
    // Infinite queries store the latest page first; older pages follow it.
    next[0] = [...(next[0] ?? []), msg]
    return next
  })
}

// Update the root message summary when a thread reply arrives. A reply must never
// be inserted into the root conversation feed as if it were a top-level message.
const countedReplies = new WeakMap<ReturnType<typeof useQueryClient>, Set<string>>()

export function bumpThreadReplyCount(qc: ReturnType<typeof useQueryClient>, channelId: string, rootMessageId: string, replyId?: string) {
  // The sender's RPC response and realtime event can arrive in either order.
  if (replyId) {
    const seen = countedReplies.get(qc) ?? new Set<string>()
    if (seen.has(replyId)) return
    seen.add(replyId)
    if (seen.size > 2000) seen.delete(seen.values().next().value!)
    countedReplies.set(qc, seen)
  }
  patchCache(qc, ['messages', channelId, null], (pages) =>
    pages.map((page) => page.map((message) => message.id === rootMessageId
      ? { ...message, reply_count: (message.reply_count ?? 0) + 1 }
      : message
    ))
  )
}

// O(n) update — called on edit/delete
export function updateMessage(qc: ReturnType<typeof useQueryClient>, channelId: string, updatedMsg: Partial<Message> & Pick<Message, 'id'>) {
  patchChannelMessages(qc, channelId, (pages) =>
    pages.map((page) =>
      page.map((m) => (m.id === updatedMsg.id ? { ...m, ...updatedMsg } : m))
    )
  )
}

// O(n) reaction toggle — no DB call needed, realtime payload has the full row
export function applyReaction(
  qc: ReturnType<typeof useQueryClient>,
  channelId: string,
  reaction: { message_id: string; user_id: string; emoji: string },
  eventType: string
) {
    patchChannelMessages(qc, channelId, (pages) =>
      pages.map((page) =>
        page.map((m) => {
          if (m.id !== reaction.message_id) return m
          const reactions = m.reactions ?? []
          if (eventType === 'DELETE') {
            return { ...m, reactions: reactions.filter((r) => !(r.user_id === reaction.user_id && r.emoji === reaction.emoji)) }
          }
          // INSERT — avoid duplicates
          const already = reactions.some((r) => r.user_id === reaction.user_id && r.emoji === reaction.emoji)
          if (already) return m
          return { ...m, reactions: [...reactions, reaction as Reaction] }
        })
      )
    )
}

// O(n) attachment append — called when uploader inserts attachment record
export function appendAttachment(
  qc: ReturnType<typeof useQueryClient>,
  channelId: string,
  attachment: { message_id: string; id: string; [key: string]: unknown }
) {
  patchChannelMessages(qc, channelId, (pages) =>
    pages.map((page) =>
      page.map((m) => {
        if (m.id !== attachment.message_id) return m
        const atts = m.attachments ?? []
        if (atts.some((a) => a.id === attachment.id)) return m
        return { ...m, attachments: [...atts, attachment as Attachment] }
      })
    )
  )
}

// Profile mini-cache: shared across hooks — O(1) lookup, never re-fetches same profile
export const profileCache = new Map<string, Profile>()

export async function fetchProfile(supabase: ReturnType<typeof createClient>, userId: string): Promise<Profile | undefined> {
  if (profileCache.has(userId)) return profileCache.get(userId)!
  const { data } = await supabase.from('profiles').select('*').eq('id', userId).single()
  if (data) profileCache.set(userId, data as Profile)
  return (data as Profile) ?? undefined
}

// ─── Main hook ────────────────────────────────────────────────────────────────

export function messageQueryOptions(channelId: string, parentId?: string) {
  const supabase = createClient()
  return infiniteQueryOptions({
    queryKey: ['messages', channelId, parentId ?? null],
    queryFn: async ({ pageParam }: { pageParam: string | null }) => {
      let q = supabase
        .from('messages')
        .select('*, reactions(*), attachments(*)')
        .eq('channel_id', channelId)
        .order('created_at', { ascending: false })
        .limit(PAGE_SIZE)

      if (parentId) q = q.eq('parent_id', parentId)
      else q = q.is('parent_id', null)
      if (pageParam) q = q.lt('created_at', pageParam)

      const { data, error } = await q
      if (error) throw new Error(error.message)
      const rawMessages = (data ?? []) as Message[]

      const userIds = [...new Set(rawMessages.map((m) => m.user_id).filter((id): id is string => Boolean(id) && !profileCache.has(id!)))]
      const ids = rawMessages.map((m) => m.id)
      // Profile hydration and reply counts are independent; do not serialize them.
      const [profilesResult, repliesResult] = await Promise.all([
        userIds.length ? supabase.from('profiles').select('*').in('id', userIds) : Promise.resolve({ data: [] }),
        !parentId && ids.length ? supabase.from('messages').select('parent_id').in('parent_id', ids).is('deleted_at', null) : Promise.resolve({ data: [] }),
      ])
      for (const profile of profilesResult.data ?? []) profileCache.set(profile.id, profile as Profile)
      const countMap = new Map<string, number>()
      for (const reply of repliesResult.data ?? []) {
        if (reply.parent_id) countMap.set(reply.parent_id, (countMap.get(reply.parent_id) ?? 0) + 1)
      }
      const messages = rawMessages.map((message) => ({
        ...message,
        profiles: profileCache.get(message.user_id ?? '') ?? undefined,
        ...(!parentId ? { reply_count: countMap.get(message.id) ?? 0 } : {}),
      })).reverse()

      return messages
    },
    initialPageParam: null as string | null,
    getNextPageParam: (firstPage) => {
      if (firstPage.length < PAGE_SIZE) return undefined
      return firstPage[0]?.created_at ?? undefined
    },
    staleTime: 30_000,
  })

}

export function useMessages(channelId: string, parentId?: string, currentUserId?: string) {
  const supabase = createClient()
  const queryClient = useQueryClient()
  void currentUserId

  const query = useInfiniteQuery(messageQueryOptions(channelId, parentId))

  useEffect(() => {
    const qc = queryClient
    let hasSubscribed = false
    const messageKey = ['messages', channelId, parentId ?? null]
    const hadCachedMessages = Boolean(qc.getQueryState(messageKey)?.dataUpdatedAt)

    const channel = supabase
      .channel(`messages:${channelId}:${parentId ?? 'root'}`)
      .on(
        // INSERT is handled by useGlobalNotifications (proven reliable).
        // This subscription only needs to handle edits and soft-deletes (UPDATE).
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'messages', filter: `channel_id=eq.${channelId}` },
        (payload: Record<string, unknown>) => {
          const row = payload.new as Message | undefined
          if (!row) return
          updateMessage(qc, channelId, row)
          if (row.parent_id && row.deleted_at) void qc.invalidateQueries({ queryKey: ['messages', channelId, null], exact: true })
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'reactions' },
        (payload: Record<string, unknown>) => {
          const eventType = payload.eventType as string
          const row = (eventType === 'DELETE' ? payload.old : payload.new) as { message_id: string; user_id: string; emoji: string } | undefined
          if (!row) return
          applyReaction(qc, channelId, row, eventType)
        }
      )
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'attachments' },
        (payload: Record<string, unknown>) => {
          const att = payload.new as { message_id: string; id: string; [key: string]: unknown } | undefined
          if (att) appendAttachment(qc, channelId, att)
        }
      )
      .subscribe((status: string) => {
        // Rejoining must fill any gap while realtime was disconnected, even if
        // the user kept this tab focused. Supabase manages channel retries.
        if (status === 'SUBSCRIBED') {
          // Cached conversations may have missed edits while closed. Refresh
          // them in the background, but do not restart an initial in-flight read.
          if (hasSubscribed || (hadCachedMessages && !qc.isFetching({ queryKey: messageKey, exact: true }))) {
            void qc.invalidateQueries({ queryKey: messageKey, exact: true })
          }
          hasSubscribed = true
        }
      })

    return () => { supabase.removeChannel(channel) }
  }, [channelId, parentId, queryClient, supabase])

  return query
}

// ─── Mutations ────────────────────────────────────────────────────────────────

export function useSendMessage() {
  const supabase = createClient()
  // No queryClient invalidation here — realtime subscription handles cache update
  return useMutation({
    mutationFn: async ({ channelId, body, parentId }: { channelId: string; body: string; parentId?: string }) => {
      const { data: messageId, error } = await supabase.rpc('send_message', {
        p_channel_id: channelId,
        p_body: body || null,
        p_parent_id: parentId ?? null,
      })
      if (error) throw new Error(error.message)
      return messageId as string
    },
    onError: () => { /* surfaces via mutation.error */ },
  })
}

export function useEditMessage() {
  const supabase = createClient()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ messageId, body }: { messageId: string; body: string; channelId: string }) => {
      const { error } = await supabase.rpc('edit_message', { p_message_id: messageId, p_body: body })
      if (error) throw new Error(error.message)
    },
    onSuccess: (_, vars) => {
      // Optimistic: update body in cache immediately
      updateMessage(queryClient, vars.channelId, { id: vars.messageId, body: vars.body, edited_at: new Date().toISOString() })
    },
  })
}

export function useDeleteMessage() {
  const supabase = createClient()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async ({ messageId }: { messageId: string; channelId: string }) => {
      const { error } = await supabase.rpc('delete_message', { p_message_id: messageId })
      if (error) throw new Error(error.message)
    },
    onSuccess: (_, vars) => {
      // Optimistic: mark deleted in cache immediately
      updateMessage(queryClient, vars.channelId, { id: vars.messageId, deleted_at: new Date().toISOString() })
      void queryClient.invalidateQueries({ queryKey: ['messages', vars.channelId, null], exact: true })
    },
  })
}
