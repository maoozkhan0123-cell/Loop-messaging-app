import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import type { Attachment } from '@/types/database'

export const maxDuration = 60
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const fail = (error: string, status: number) => NextResponse.json({ error }, { status })

export async function POST(request: Request) {
  let committed: { messageId: string; channelId: string } | null = null
  const saved = () => NextResponse.json({ success: true, ...committed, message: null })
  try {
    const origin = request.headers.get('origin')
    if (origin && origin !== new URL(request.url).origin) return fail('Invalid origin.',403)
    const client = await createClient()
    const { data: { user }, error: authError } = await client.auth.getUser()
    if (authError || !user) return fail('Sign in to forward a message.',401)
    const input = await request.json()
    if (!input || ![input.messageId,input.channelId,input.requestId].every((id) => typeof id==='string' && uuid.test(id))) return fail('Invalid forwarding request.',400)
    const { messageId, channelId, requestId } = input as { messageId: string; channelId: string; requestId: string }
    const admin = createAdminClient()
    // Explicit membership checks supplement RLS; even a public channel must be joined.
    const { data: target, error: targetError } = await client.from('channel_members').select('channel_id,channels(archived_at)').eq('channel_id',channelId).eq('user_id',user.id).maybeSingle()
    if (targetError) return fail('Could not check the destination. Please retry.',503)
    const relation = target?.channels as unknown as { archived_at: string | null } | { archived_at: string | null }[] | null
    const destination = Array.isArray(relation) ? relation[0] : relation
    if (!target || !destination || destination.archived_at !== null) return fail('Join an active conversation before forwarding to it.',403)

    const { data: previous, error: previousError } = await admin.from('message_forward_requests').select('message_id,source_message_id,target_channel_id').eq('user_id',user.id).eq('request_id',requestId).maybeSingle()
    if (previousError) return fail('Message forwarding is temporarily unavailable.',503)
    if (previous && (previous.source_message_id!==messageId || previous.target_channel_id!==channelId)) return fail('This request was already used. Close the dialog and try again.',409)
    let forwardedId: string | null = previous?.message_id ?? null
    if (forwardedId) committed = { messageId: forwardedId, channelId }
    if (!forwardedId) {
      const { data: source, error: sourceError } = await client.from('messages').select('id,channel_id,body,attachments(*)').eq('id',messageId).is('deleted_at',null).maybeSingle()
      if (sourceError) return fail('Could not load the source message. Please retry.',503)
      if (!source) return fail('The original message is no longer available.',404)
      const { data: member, error: memberError } = await client.from('channel_members').select('channel_id').eq('channel_id',source.channel_id).eq('user_id',user.id).maybeSingle()
      if (memberError) return fail('Could not check message access. Please retry.',503)
      if (!member) return fail('You no longer have access to the original conversation.',403)
      const attachments = (source.attachments ?? []) as Attachment[]
      if (attachments.length>20) return fail('A maximum of 20 attachments can be forwarded together.',400)
      if (!source.body?.trim() && !attachments.length) return fail('This message has no content to forward.',400)
      const attempt = randomUUID()
      const copies: { attachment_id: string; object_key: string }[] = []
      // Separate attempt directories prevent one retry from deleting another's files.
      for (const attachment of attachments) {
        const key = `${user.id}/forwards/${requestId}/${attempt}/${attachment.id}`
        const { error } = await admin.storage.from('attachments').copy(attachment.object_key,key)
        if (error) {
          if (copies.length) await admin.storage.from('attachments').remove(copies.map((copy) => copy.object_key))
          return fail('An attachment could not be copied. Nothing was forwarded; please retry.',502)
        }
        copies.push({ attachment_id: attachment.id, object_key: key })
      }
      const { data: result, error } = await admin.rpc('forward_message', {
        p_actor_id: user.id, p_source_message_id: messageId, p_target_channel_id: channelId,
        p_request_id: requestId, p_copies: copies,
      })
      if (error || !result) {
        // A connection failure may happen AFTER commit. Never delete copies on
        // an uncertain response; repeating this request id recovers the result.
        // A Postgres SQLSTATE confirms transaction rollback, making cleanup safe.
        if (error?.code && /^[0-9A-Z]{5}$/.test(error.code) && copies.length) await admin.storage.from('attachments').remove(copies.map((copy) => copy.object_key))
        return fail(error?.code==='42501' ? 'The source or destination is no longer available.' : 'Could not confirm forwarding. Retry to check without sending a duplicate.', error?.code==='42501'?403:503)
      }
      forwardedId = result as string
      committed = { messageId: forwardedId, channelId }
      // If another request won the race, remove only this unused attempt's copies.
      if (copies.length) {
        const { data: saved, error: savedError } = await admin.from('attachments').select('object_key').eq('message_id',forwardedId)
        if (!savedError && saved) {
          const used = new Set(saved.map((item: { object_key: string }) => item.object_key))
          const unused = copies.filter((copy) => !used.has(copy.object_key)).map((copy) => copy.object_key)
          if (unused.length) await admin.storage.from('attachments').remove(unused)
        }
      }
    }
    // Profiles also relate to messages through reactions and saved_messages.
    // A bare profiles(*) embed is ambiguous in the production schema (PGRST201).
    const [messageResult, profileResult] = await Promise.all([
      client.from('messages').select('*,attachments(*),reactions(*)').eq('id',forwardedId).maybeSingle(),
      client.from('profiles').select('*').eq('id',user.id).maybeSingle(),
    ])
    if (messageResult.error || !messageResult.data) return saved()
    const message = { ...messageResult.data, profiles: profileResult.error ? undefined : profileResult.data ?? undefined }
    return NextResponse.json({ success: true, ...committed, message })
  } catch (error) {
    // Enrichment and unused-file cleanup are best-effort AFTER the database has
    // confirmed the commit. Do not invite another send for a successful forward.
    if (committed) return saved()
    return fail(error instanceof SyntaxError ? 'Invalid request.' : 'Unable to forward the message. Please retry.',error instanceof SyntaxError?400:503)
  }
}
