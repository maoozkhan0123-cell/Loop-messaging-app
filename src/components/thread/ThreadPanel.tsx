'use client'

import { X, CornerUpRight } from 'lucide-react'
import { useCallback, useSyncExternalStore } from 'react'
import { useQueryClient, type InfiniteData } from '@tanstack/react-query'
import { Message } from '@/components/messages/Message'
import { MessageList } from '@/components/messages/MessageList'
import { MessageInput } from '@/components/messages/MessageInput'
import type { Message as MessageType } from '@/types/database'
import { ChatFileDropZone } from '@/components/messages/ChatFileDropZone'

interface ThreadPanelProps {
  message: MessageType
  channelId: string
  currentUserId: string
  onClose: () => void
  onCreateTask?: (message: MessageType) => void
  linkedContext?: MessageType[]
  highlightMessageId?: string
}

export function ThreadPanel({ message, channelId, currentUserId, onClose, onCreateTask, linkedContext, highlightMessageId }: ThreadPanelProps) {
  const queryClient = useQueryClient()
  const subscribe = useCallback((notify: () => void) => queryClient.getQueryCache().subscribe(notify), [queryClient])
  const getMessage = useCallback(() => queryClient.getQueryData<InfiniteData<MessageType[]>>(['messages', channelId, null])?.pages.flat().find((item) => item.id === message.id) ?? message, [queryClient, channelId, message])
  const currentMessage = useSyncExternalStore(subscribe, getMessage, () => message)
  return (
    <ChatFileDropZone className="flex min-w-0 w-full flex-col h-full border-l border-[var(--ui-border)] bg-[var(--surface-subtle)]">
      {/* Header */}
      <div className="flex items-center justify-between px-4 h-12 border-b border-[var(--ui-border)] flex-shrink-0 bg-[var(--surface)]">
        <div className="flex items-center gap-2">
          <CornerUpRight size={14} className="text-[var(--muted-foreground)]" />
          <h2 className="text-sm font-semibold text-[var(--foreground)]">Thread</h2>
        </div>
        <button
          type="button"
          aria-label="Close thread"
          onClick={onClose}
          className="p-1 rounded hover:bg-[var(--surface-muted)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] transition-colors"
        >
          <X size={16} />
        </button>
      </div>

      {/* Root message */}
      <div className="px-0 py-2 border-b border-[var(--ui-border)] bg-[var(--surface)]">
        <Message
          message={currentMessage}
          channelId={channelId}
          currentUserId={currentUserId}
          showHeader={true}
          onCreateTask={onCreateTask}
        />
      </div>

      <div className="text-xs font-medium text-[var(--muted-foreground)] px-4 py-2 border-b border-[var(--ui-border)]">
        {(currentMessage.reply_count ?? 0)} {currentMessage.reply_count === 1 ? 'reply' : 'replies'}
      </div>

      {/* Replies */}
      <div className="flex-1 overflow-hidden flex flex-col min-h-0">
        <MessageList
          channelId={channelId}
          currentUserId={currentUserId}
          parentId={message.id}
          onCreateTask={onCreateTask}
          linkedContext={linkedContext}
          highlightMessageId={highlightMessageId}
        />
      </div>

      {/* Reply input */}
      <MessageInput
        channelId={channelId}
        parentId={message.id}
        placeholder="Reply..."
      />
    </ChatFileDropZone>
  )
}
