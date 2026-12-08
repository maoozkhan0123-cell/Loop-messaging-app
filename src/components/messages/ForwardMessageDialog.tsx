'use client'

import { useRef, useState } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Forward, Search, X } from 'lucide-react'
import { useQueryClient } from '@tanstack/react-query'
import { useChannels } from '@/hooks/useChannels'
import { appendMessage } from '@/hooks/useMessages'
import { useToast } from '@/components/ui/Toaster'
import type { Message } from '@/types/database'

export function ForwardMessageDialog({ message, onClose }: { message: Message; onClose: () => void }) {
  const { data: channels = [], isLoading, isError, refetch } = useChannels()
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const [search,setSearch] = useState('')
  const [selected,setSelected] = useState('')
  const [sending,setSending] = useState(false)
  const [error,setError] = useState<string | null>(null)
  const busy = useRef(false)
  const requests = useRef(new Map<string,string>())
  const label = (channel: typeof channels[number]) => channel.type==='dm' ? channel.other_member?.display_name || 'Direct message' : channel.name || (channel.type==='group_dm'?'Group conversation':'Channel')
  const available = channels.filter((channel) => !channel.archived_at && label(channel).toLowerCase().includes(search.trim().toLowerCase()))
  const forward = async () => {
    if (!selected || busy.current) return
    busy.current = true; setSending(true); setError(null)
    const requestId = requests.current.get(selected) || crypto.randomUUID()
    requests.current.set(selected,requestId)
    try {
      const response = await fetch('/api/messages/forward', {
        method:'POST', headers:{'Content-Type':'application/json'},
        body:JSON.stringify({ messageId:message.id, channelId:selected, requestId }),
      })
      const result = await response.json()
      if (!response.ok) throw new Error(result.error || 'Unable to forward. Please retry.')
      if (result.message) appendMessage(queryClient,selected,null,result.message as Message)
      else if (result.success === true && result.messageId && result.channelId === selected) {
        void queryClient.invalidateQueries({queryKey:['messages',selected]})
      } else throw new Error('The server could not confirm forwarding. Please retry.')
      void queryClient.invalidateQueries({queryKey:['channels']})
      void queryClient.invalidateQueries({queryKey:['channel-files',selected]})
      void queryClient.invalidateQueries({queryKey:['my-files']})
      toast({title:'Message forwarded',type:'success'})
      onClose()
    } catch (cause) { setError(cause instanceof Error?cause.message:'Unable to forward. Please retry.') }
    finally { busy.current=false; setSending(false) }
  }
  return <Dialog.Root open onOpenChange={(open) => { if (!open && !busy.current) onClose() }}>
    <Dialog.Portal>
      <Dialog.Overlay className="fixed inset-0 z-[600] bg-black/40"/>
      <Dialog.Content className="fixed left-1/2 top-1/2 z-[601] flex max-h-[85dvh] w-[calc(100%-32px)] max-w-md -translate-x-1/2 -translate-y-1/2 flex-col rounded-2xl bg-[var(--surface)] text-[var(--foreground)] p-5 shadow-xl">
        <div className="flex items-center justify-between gap-3"><Dialog.Title className="text-lg font-bold">Forward message</Dialog.Title><Dialog.Close disabled={sending} aria-label="Close forwarding" className="flex h-10 w-10 items-center justify-center rounded-lg hover:bg-[var(--surface-muted)]"><X size={18}/></Dialog.Close></div>
        <Dialog.Description className="mb-3 text-sm text-[var(--muted-foreground)]">Choose a conversation to send a copy to.</Dialog.Description>
        <div className="mb-4 max-h-28 overflow-y-auto rounded-lg bg-[var(--surface-muted)] p-3 text-sm">
          {message.body && <p className="whitespace-pre-wrap break-words line-clamp-3">{message.body}</p>}
          {(message.attachments?.length ?? 0)>0 && <p className="mt-1 text-xs text-[var(--muted-foreground)]">{message.attachments!.length} attachment{message.attachments!.length===1?'':'s'} included</p>}
        </div>
        <label className="mb-3 flex items-center gap-2 rounded-lg border border-[var(--ui-border)] px-3"><Search size={16} className="text-gray-400"/><input aria-label="Search conversations" value={search} onChange={(event) => setSearch(event.target.value)} className="h-11 min-w-0 flex-1 bg-transparent text-base outline-none" placeholder="Search chats and channels"/></label>
        <div className="min-h-0 flex-1 overflow-y-auto" role="group" aria-label="Forward destination">
          {isLoading ? <p className="py-4 text-sm text-[var(--muted-foreground)]">Loading conversations…</p> : isError ? <button onClick={() => void refetch()} className="py-4 text-sm text-red-600">Could not load conversations. Retry</button> : available.length===0 ? <p className="py-4 text-sm text-[var(--muted-foreground)]">No conversations found.</p> : available.map((channel) => <button type="button" key={channel.id} disabled={sending} aria-pressed={selected===channel.id} onClick={() => {setSelected(channel.id);setError(null)}} className={`mb-1 flex min-h-11 w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm ${selected===channel.id?'bg-blue-50 text-blue-700 ring-1 ring-inset ring-blue-400':'hover:bg-[var(--surface-muted)]'}`}><span className="truncate">{channel.type==='public'||channel.type==='private'?'# ':''}{label(channel)}</span></button>)}
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
        <button type="button" disabled={!selected || sending} onClick={() => void forward()} className="mt-4 flex min-h-11 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-semibold text-white disabled:opacity-50"><Forward size={16}/>{sending?'Forwarding…':'Forward'}</button>
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>
}
