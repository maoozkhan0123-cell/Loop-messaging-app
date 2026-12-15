'use client'

import { useState, useRef, useCallback, useEffect } from 'react'
import {
  Smile, Paperclip, Send, Bold, Italic, Strikethrough, Code,
  Link2, List, ListOrdered, Quote, AtSign, Mic, MicOff, Plus, X, FileText, Clock,
} from 'lucide-react'
import dynamic from 'next/dynamic'
import type { EmojiClickData } from 'emoji-picker-react'
const EmojiPicker = dynamic(() => import('emoji-picker-react'), { ssr: false })
import { useTypingIndicator } from '@/hooks/useTypingIndicator'
import { useProfile } from '@/hooks/useProfile'
import { createClient } from '@/lib/supabase/client'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Avatar } from '@/components/ui/Avatar'
import { useAllProfiles } from '@/hooks/useProfiles'
import type { Message } from '@/types/database'
import { cn, formatFileSize, isImageMime } from '@/lib/utils'
import { usePreferences } from '@/hooks/usePreferences'
import { appendMessage, bumpThreadReplyCount } from '@/hooks/useMessages'
import { htmlToMarkdown, markdownToHtml } from '@/lib/richText'
import { useVoiceRecorder } from '@/hooks/useVoiceRecorder'
import { MAX_MESSAGE_FILE_SIZE_BYTES, MAX_MESSAGE_FILE_SIZE_MB } from '@/lib/uploadLimits'
import { isFileDrag, useChatFileDropTarget } from './ChatFileDropZone'

// About 8 lines of 14px text before the box starts scrolling.
const MAX_INPUT_HEIGHT = 208

const MAX_MESSAGE_LENGTH = 10_000
const ALLOWED_MIME_TYPES = new Set([
  // Images
  'image/jpeg', 'image/png', 'image/gif', 'image/webp', 'image/svg+xml', 'image/heic',
  // Documents
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  // Text
  'text/plain', 'text/csv', 'text/markdown',
  // Archives
  'application/zip', 'application/x-zip-compressed',
  // Audio (voice notes)
  'audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg',
  // Video
  'video/mp4', 'video/webm',
])

interface MessageInputProps {
  channelId: string
  parentId?: string
  placeholder?: string
  onFileDrop?: (files: File[]) => void // kept for backward compat
}

export function MessageInput(props: MessageInputProps) {
  return <MessageComposer key={`${props.channelId}:${props.parentId ?? 'root'}`} {...props} />
}

function MessageComposer({ channelId, parentId, placeholder }: MessageInputProps) {
  const draftKey = `bysync.draft.${channelId}.${parentId ?? 'root'}`
  const [body, setBody] = useState(() => {
    try { return sessionStorage.getItem(draftKey) ?? '' } catch { return '' }
  })
  const [pendingFiles, setPendingFiles] = useState<File[]>([])
  const [pendingPreviews, setPendingPreviews] = useState<Map<File, string>>(new Map())
  const [uploadingSet, setUploadingSet] = useState<Set<File>>(new Set())
  const [showEmoji, setShowEmoji] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isSending, setIsSending] = useState(false)
  const [scheduleOpen, setScheduleOpen] = useState(false)
  const [scheduleFor, setScheduleFor] = useState('')
  const [scheduleMin, setScheduleMin] = useState('')

  const editorRef = useRef<HTMLDivElement>(null)
  const savedRangeRef = useRef<Range | null>(null)
  const [active, setActive] = useState<Record<string, boolean>>({})
  const [linkOpen, setLinkOpen] = useState(false)
  const [linkUrl, setLinkUrl] = useState('')
  const fileInputRef = useRef<HTMLInputElement>(null)
  const emojiRef = useRef<HTMLDivElement>(null)
  const emojiBtnRef = useRef<HTMLButtonElement>(null)
  const sendingRef = useRef(false)
  const pickerSelectionRef = useRef(false)
  const previewUrlsRef = useRef(new Set<string>())

  // Pre-upload tracking — files are uploaded the moment they're attached,
  // so by the time the user clicks Send the bytes are already in Supabase Storage.
  const uploadedKeysRef = useRef(new Map<File, string | null>()) // File → objectKey (null = failed)
  const uploadPromisesRef = useRef(new Map<File, Promise<string | null>>())

  const { sendTyping } = useTypingIndicator(channelId)
  const { data: profile } = useProfile()
  const { data: allProfiles = [] } = useAllProfiles()
  // People who can be @mentioned: the other members of this conversation.
  const { data: memberIds = [] } = useQuery({
    queryKey: ['channel-member-ids', channelId],
    staleTime: 60_000,
    queryFn: async () => {
      const { data } = await createClient().from('channel_members').select('user_id').eq('channel_id', channelId)
      return ((data ?? []) as Array<{ user_id: string }>).map((row) => row.user_id)
    },
  })
  const [mention, setMention] = useState<{ query: string; node: Text; start: number; index: number } | null>(null)
  const mentionMatches = mention
    ? allProfiles.filter((person) => person.id !== profile?.id && memberIds.includes(person.id) && person.display_name.toLowerCase().includes(mention.query.toLowerCase())).slice(0, 6)
    : []
  const supabase = createClient()
  const queryClient = useQueryClient()
  const { preferences } = usePreferences()

  /** Replaces the whole message (draft restore, clear after send, failed send). */
  const replaceBody = useCallback((markdown: string) => {
    setBody(markdown)
    if (editorRef.current) editorRef.current.innerHTML = markdownToHtml(markdown)
  }, [])

  // Restore and preserve unsent text per conversation. Files remain session-only.
  useEffect(() => {
    try { replaceBody(sessionStorage.getItem(draftKey) ?? '') } catch { replaceBody('') }
  }, [draftKey, replaceBody])

  useEffect(() => {
    try {
      if (body) sessionStorage.setItem(draftKey, body)
      else sessionStorage.removeItem(draftKey)
    } catch {}
  }, [body, draftKey])

  // Cleanup on unmount
  useEffect(() => {
    const previewUrls = previewUrlsRef.current
    return () => {
      previewUrls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [])

  // Close emoji picker on outside click
  useEffect(() => {
    if (!showEmoji) return
    const handler = (e: MouseEvent) => {
      if (!emojiRef.current?.contains(e.target as Node) && !emojiBtnRef.current?.contains(e.target as Node))
        setShowEmoji(false)
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [showEmoji])

  // ── Add files + immediate pre-upload ─────────────────────────────────────
  // Files are uploaded to Supabase Storage the MOMENT they are attached.
  // By the time the user clicks Send, upload is done (or close to done).
  // Send only needs to write the tiny DB record — images appear in milliseconds.
  const uploadFile = useCallback((file: File): Promise<string | null> => {
    const uploadedKey = uploadedKeysRef.current.get(file)
    if (uploadedKey) return Promise.resolve(uploadedKey)
    const existing = uploadPromisesRef.current.get(file)
    if (existing && uploadedKey !== null) return existing
    if (!profile?.id) return Promise.resolve(null)

    const safeExt = file.name.includes('.') ? file.name.split('.').pop()!.toLowerCase().replace(/[^a-z0-9]/g, '') : 'bin'
    const objectKey = `${profile.id}/${channelId}/${crypto.randomUUID()}.${safeExt}`
    setUploadingSet((prev) => new Set(prev).add(file))
    const promise = (async () => {
      try {
        const { error: uploadError } = await supabase.storage.from('attachments').upload(objectKey, file, { upsert: false })
        const key = uploadError ? null : objectKey
        uploadedKeysRef.current.set(file, key)
        return key
      } catch {
        uploadedKeysRef.current.set(file, null)
        return null
      } finally {
        setUploadingSet((prev) => { const next = new Set(prev); next.delete(file); return next })
      }
    })()
    uploadPromisesRef.current.set(file, promise)
    return promise
  }, [supabase, profile?.id, channelId])

  const addFiles = useCallback((newFiles: File[]) => {
    if (!profile?.id) {
      setError('Your session is not ready. Please refresh and try again.')
      return
    }
    const valid: File[] = []
    const rejected: string[] = []

    for (const f of newFiles) {
      if (f.size > MAX_MESSAGE_FILE_SIZE_BYTES) { rejected.push(`${f.name}: exceeds ${MAX_MESSAGE_FILE_SIZE_MB} MB limit`); continue }
      if (f.type && !ALLOWED_MIME_TYPES.has(f.type)) { rejected.push(`${f.name}: file type not allowed`); continue }
      valid.push(f)
    }

    setError(rejected.length > 0 ? rejected.join('\n') : null)
    if (valid.length === 0) return

    setPendingFiles((prev) => [...prev, ...valid])
    const previews = valid.filter((file) => file.type.startsWith('image/') || file.type.startsWith('audio/')).map((file) => {
      const preview = URL.createObjectURL(file)
      previewUrlsRef.current.add(preview)
      return [file, preview] as const
    })
    setPendingPreviews((prev) => new Map([...prev, ...previews]))
    for (const file of valid) {
      void uploadFile(file)
    }
    // Native file pickers return focus to the attachment button. Restore the
    // composer after the picker closes so Enter sends files without a mouse click.
    requestAnimationFrame(() => editorRef.current?.focus({ preventScroll: true }))
  }, [profile?.id, uploadFile])

  const hasDropZone = useChatFileDropTarget(addFiles)
  const voice = useVoiceRecorder(file => addFiles([file]), setError)
  const isRecording = voice.phase === 'recording'
  const voiceBusy = voice.phase !== 'idle'

  const removeFile = (idx: number) => {
    if (sendingRef.current) return
    const file = pendingFiles[idx]
    const preview = pendingPreviews.get(file)
    if (preview) { URL.revokeObjectURL(preview); previewUrlsRef.current.delete(preview) }
    setPendingFiles((prev) => prev.filter((_, i) => i !== idx))
    setPendingPreviews((prev) => { const next = new Map(prev); next.delete(file); return next })
    setUploadingSet((prev) => { const s = new Set(prev); s.delete(file); return s })
    const pendingUpload = uploadPromisesRef.current.get(file)
    if (pendingUpload) {
      void pendingUpload.then((objectKey) => {
        if (objectKey) void supabase.storage.from('attachments').remove([objectKey])
        uploadedKeysRef.current.delete(file)
        uploadPromisesRef.current.delete(file)
      })
    }
    uploadedKeysRef.current.delete(file)
    uploadPromisesRef.current.delete(file)
    editorRef.current?.focus({ preventScroll: true })
  }

  // ── Send ───────────────────────────────────────────────────────────────────
  const handleSend = useCallback(async () => {
    const trimmed = body.trim()
    if ((!trimmed && pendingFiles.length === 0) || sendingRef.current || isSending || voiceBusy) return
    if (trimmed.length > MAX_MESSAGE_LENGTH) {
      setError(`Message too long (${trimmed.length.toLocaleString()} / ${MAX_MESSAGE_LENGTH.toLocaleString()} characters)`)
      return
    }

    setError(null)
    sendingRef.current = true
    setIsSending(true)
    const savedBody = trimmed
    const savedFiles = [...pendingFiles]
    const sentFiles = new Set<File>()

    try {
      // Keep the draft until uploads and message creation succeed. A failed
      // upload must not create a blank message or discard the selected files.
      const objectKeys = new Map<File, string>()
      const uploadErrors = savedFiles.length ? (await Promise.all(savedFiles.map(async (file) => {
        const key = await uploadFile(file)
        if (!key) return `${file.name}: upload failed`
        objectKeys.set(file, key)
        return null
      }))).filter(Boolean) : []
      if (uploadErrors.length) throw new Error(`Files could not be sent. Please retry:\n${uploadErrors.join('\n')}`)

      // Step 1: Persist the message before acknowledging it in the UI.
      const { data: messageId, error: msgErr } = await supabase.rpc('send_message', {
        p_channel_id: channelId,
        p_body: savedBody || null,
        p_parent_id: parentId ?? null,
      })
      if (msgErr) throw new Error(msgErr.message)
      if (!messageId) throw new Error('No message ID returned')
      if (editorRef.current && htmlToMarkdown(editorRef.current) === body) replaceBody('')

      // Step 2: Display the confirmed message without waiting for realtime.
      const optimisticMsg: Message = {
        id: messageId as string,
        channel_id: channelId,
        user_id: profile?.id ?? null,
        parent_id: parentId ?? null,
        body: savedBody || null,
        edited_at: null,
        deleted_at: null,
        created_at: new Date().toISOString(),
        profiles: profile ?? undefined,
        reactions: [],
        attachments: [],
        reply_count: 0,
      }
      appendMessage(queryClient, channelId, parentId ?? null, optimisticMsg)
      if (parentId) bumpThreadReplyCount(queryClient, channelId, parentId, optimisticMsg.id)

      // Step 3: Insert attachment records.
      // Retain failed attachments so they can be retried without sending the
      // message text again. Successful files are removed from the composer.
      if (savedFiles.length > 0) {
        const { data: { user } } = await supabase.auth.getUser()

        const attachmentErrors = (await Promise.all(savedFiles.map(async (file) => {
          try {
            const objectKey = objectKeys.get(file)!

            const { error: attachmentError } = await supabase.from('attachments').insert({
              message_id: messageId as string,
              uploader_id: user?.id ?? null,
              object_key: objectKey,
              file_name: file.name,
              mime_type: file.type || null,
              size_bytes: file.size,
            })
            if (attachmentError) {
              return `${file.name}: ${attachmentError.message}`
            }
            sentFiles.add(file)
            return null
            // Realtime INSERT on attachments → appendAttachment → image appears in chat
          } catch (fileError) {
            return `${file.name}: ${fileError instanceof Error ? fileError.message : 'upload failed'}`
          }
        }))).filter(Boolean)
        if (attachmentErrors.length) setError(`Message sent, but some files failed. Please retry the remaining files:\n${attachmentErrors.join('\n')}`)
        void queryClient.invalidateQueries({ queryKey: ['my-files'] })
        void queryClient.invalidateQueries({ queryKey: ['channel-files', channelId] })
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send')
    } finally {
      setPendingFiles((prev) => prev.filter((file) => !sentFiles.has(file)))
      setPendingPreviews((prev) => {
        const next = new Map(prev)
        sentFiles.forEach((file) => next.delete(file))
        return next
      })
      sentFiles.forEach((file) => {
        const preview = pendingPreviews.get(file)
        if (preview) { URL.revokeObjectURL(preview); previewUrlsRef.current.delete(preview) }
        uploadedKeysRef.current.delete(file)
        uploadPromisesRef.current.delete(file)
      })
      sendingRef.current = false
      setIsSending(false)
    }
  }, [body, pendingFiles, pendingPreviews, channelId, parentId, isSending, voiceBusy, supabase, profile, queryClient, uploadFile, replaceBody])

  const handleSchedule = async () => {
    const trimmed = body.trim()
    if (!trimmed || !profile?.id || !scheduleFor || voiceBusy) return
    const when = new Date(scheduleFor)
    if (when <= new Date()) { setError('Choose a time in the future.'); return }
    setIsSending(true); setError(null)
    try {
      const { error: scheduleError } = await supabase.from('scheduled_messages').insert({
        user_id: profile.id, channel_id: channelId, parent_id: parentId ?? null,
        body: trimmed, scheduled_for: when.toISOString(), status: 'pending',
      })
      if (scheduleError) throw scheduleError
      replaceBody(''); setScheduleFor(''); setScheduleOpen(false)
      try { sessionStorage.removeItem(draftKey) } catch {}
      void queryClient.invalidateQueries({ queryKey: ['scheduled-messages'] })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Could not schedule this message. Apply migration 010 first.')
    } finally { setIsSending(false) }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return
    if (mention && mentionMatches.length) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const step = e.key === 'ArrowDown' ? 1 : -1; setMention({ ...mention, index: (mention.index + step + mentionMatches.length) % mentionMatches.length }); return }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickMention(mentionMatches[mention.index]?.display_name ?? mentionMatches[0].display_name); return }
      if (e.key === 'Escape') { e.preventDefault(); setMention(null); return }
    }
    if (e.key === 'Enter' && !e.shiftKey && (preferences.enterToSend || e.ctrlKey || e.metaKey)) {
      e.preventDefault()
      if (!e.repeat) void handleSend()
      return
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'x') { e.preventDefault(); format('strikeThrough') }
  }

  const syncFromEditor = () => {
    const el = editorRef.current
    if (!el) return
    const markdown = htmlToMarkdown(el)
    // Leave the box truly empty so the placeholder shows again.
    if (!markdown && !el.querySelector('ul,ol,blockquote,pre')) el.innerHTML = ''
    setBody(markdown)
    if (error && !markdown) setError(null)
  }

  const handleInput = () => {
    syncFromEditor()
    updateMention()
    if (profile) sendTyping(profile.display_name)
  }

  // ── @mentions ──────────────────────────────────────────────────────────────
  // "@" plus letters right before the cursor opens the people list for this conversation.
  const updateMention = () => {
    const selection = document.getSelection()
    const node = selection?.anchorNode
    if (!selection?.isCollapsed || !node || node.nodeType !== Node.TEXT_NODE || !editorRef.current?.contains(node)) { setMention(null); return }
    const before = (node.textContent ?? '').slice(0, selection.anchorOffset)
    const match = before.match(/(^|\s)@([A-Za-z.'-]*(?: [A-Za-z.'-]*)?)$/)
    setMention(match ? { query: match[2], node: node as Text, start: selection.anchorOffset - match[2].length - 1, index: 0 } : null)
  }

  const pickMention = (name: string) => {
    if (!mention) return
    const selection = document.getSelection()
    if (!selection) return
    const range = document.createRange()
    range.setStart(mention.node, mention.start)
    range.setEnd(mention.node, selection.anchorNode === mention.node ? selection.anchorOffset : (mention.node.textContent ?? '').length)
    selection.removeAllRanges(); selection.addRange(range)
    document.execCommand('insertText', false, `@${name} `)
    setMention(null)
    syncFromEditor()
  }

  // ── Formatting ─────────────────────────────────────────────────────────────
  // Highlight the toolbar buttons that apply at the cursor, like Slack.
  const refreshActive = useCallback(() => {
    const el = editorRef.current
    const selection = document.getSelection()
    if (!el || !selection?.rangeCount || !el.contains(selection.anchorNode)) return
    savedRangeRef.current = selection.getRangeAt(0).cloneRange()
    const block = String(document.queryCommandValue('formatBlock')).toLowerCase()
    const inCode = !!(selection.anchorNode instanceof Element ? selection.anchorNode : selection.anchorNode?.parentElement)?.closest('code')
    setActive({
      bold: document.queryCommandState('bold'),
      italic: document.queryCommandState('italic'),
      strikeThrough: document.queryCommandState('strikeThrough'),
      insertOrderedList: document.queryCommandState('insertOrderedList'),
      insertUnorderedList: document.queryCommandState('insertUnorderedList'),
      blockquote: block === 'blockquote',
      pre: block === 'pre',
      code: inCode,
    })
  }, [])

  useEffect(() => {
    document.addEventListener('selectionchange', refreshActive)
    return () => document.removeEventListener('selectionchange', refreshActive)
  }, [refreshActive])

  /** Puts the cursor back where it was before a toolbar click or picker. */
  const restoreSelection = () => {
    const el = editorRef.current
    if (!el) return
    el.focus()
    const selection = document.getSelection()
    const range = savedRangeRef.current
    if (selection && range && el.contains(range.startContainer)) { selection.removeAllRanges(); selection.addRange(range) }
    else if (selection) { const end = document.createRange(); end.selectNodeContents(el); end.collapse(false); selection.removeAllRanges(); selection.addRange(end) }
  }

  const format = (command: string) => {
    restoreSelection()
    document.execCommand('styleWithCSS', false, 'false')
    if (command === 'blockquote' || command === 'pre') {
      const current = String(document.queryCommandValue('formatBlock')).toLowerCase()
      document.execCommand('formatBlock', false, current === command ? 'div' : command)
    } else {
      document.execCommand(command)
    }
    syncFromEditor(); refreshActive()
  }

  const toggleInlineCode = () => {
    restoreSelection()
    const selection = document.getSelection()
    if (!selection?.rangeCount) return
    const range = selection.getRangeAt(0)
    const startEl = range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement
    const existing = startEl?.closest('code')
    if (existing && editorRef.current?.contains(existing)) {
      existing.replaceWith(document.createTextNode(existing.textContent ?? ''))
    } else {
      const code = document.createElement('code')
      code.textContent = range.collapsed ? 'code' : range.toString()
      range.deleteContents()
      range.insertNode(code)
      // A zero-width space after the code lets typing continue outside it.
      const after = document.createTextNode('\u200B')
      code.after(after)
      const caret = document.createRange()
      if (range.collapsed && code.textContent === 'code') caret.selectNodeContents(code)
      else caret.setStart(after, 1)
      selection.removeAllRanges(); selection.addRange(caret)
    }
    syncFromEditor(); refreshActive()
  }

  const openLink = () => {
    restoreSelection()
    setLinkUrl('')
    setLinkOpen(true)
  }

  const applyLink = () => {
    const raw = linkUrl.trim()
    setLinkOpen(false)
    if (!raw) return
    const url = /^(https?:\/\/|mailto:)/i.test(raw) ? raw : `https://${raw}`
    restoreSelection()
    const selection = document.getSelection()
    if (selection?.isCollapsed) {
      const link = document.createElement('a')
      link.href = url; link.textContent = raw
      selection.getRangeAt(0).insertNode(link)
      const caret = document.createRange(); caret.setStartAfter(link)
      selection.removeAllRanges(); selection.addRange(caret)
    } else {
      document.execCommand('createLink', false, url)
    }
    syncFromEditor()
  }

  /** Inserts plain text at the cursor (emoji, @). */
  const insertText = (text: string) => {
    restoreSelection()
    document.execCommand('insertText', false, text)
    syncFromEditor()
  }

  const handleEmojiSelect = (data: EmojiClickData) => {
    setShowEmoji(false)
    insertText(data.emoji)
  }

  // ── Drag & drop ────────────────────────────────────────────────────────────
  const handleDragOver = (e: React.DragEvent) => { if (hasDropZone || !isFileDrag(e.dataTransfer)) return; e.preventDefault(); setIsDragging(true) }
  const handleDragLeave = () => setIsDragging(false)
  const handleDrop = (e: React.DragEvent) => {
    if (hasDropZone || !isFileDrag(e.dataTransfer)) return
    e.preventDefault(); setIsDragging(false)
    const files = Array.from(e.dataTransfer.files)
    if (files.length) addFiles(files)
  }
  const handlePaste = (e: React.ClipboardEvent) => {
    const files = Array.from(e.clipboardData.files).filter((f) => f.type.startsWith('image/'))
    if (files.length > 0) { e.preventDefault(); addFiles(files); return }
    // Paste as plain text so styles from other apps don't leak into the message.
    e.preventDefault()
    document.execCommand('insertText', false, e.clipboardData.getData('text/plain'))
  }
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? [])
    if (files.length) {
      pickerSelectionRef.current = true
      addFiles(files)
    }
    e.target.value = ''
  }

  const handlePickerKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    // Windows/Electron can restore focus to the picker button AFTER the frame
    // that focused the editor. Only handle that return from a file selection;
    // normal keyboard activation of Add files/Remove/other controls is unchanged.
    if (event.key !== 'Enter') { pickerSelectionRef.current = false; return }
    if (!pickerSelectionRef.current || !pendingFiles.length || event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    const target = event.target as HTMLElement
    if (target !== fileInputRef.current && !target.closest('[data-file-picker]')) return
    event.preventDefault()
    editorRef.current?.focus({ preventScroll: true })
    handleKeyDown(event)
  }

  // ── Voice recording ────────────────────────────────────────────────────────

  const formatSeconds = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
  const bodyLen = body.length
  const nearLimit = bodyLen > MAX_MESSAGE_LENGTH * 0.8
  const overLimit = bodyLen > MAX_MESSAGE_LENGTH
  const canSend = (!!body.trim() || pendingFiles.length > 0) && !isSending && !overLimit && !voiceBusy

  return (
    <div className="relative px-3 sm:px-5 pb-3 sm:pb-5 flex-shrink-0">
      {mention && mentionMatches.length > 0 && (
        <div role="listbox" aria-label="Mention someone" className="absolute bottom-full left-3 right-3 z-[210] mb-1 max-w-sm overflow-hidden rounded-xl border border-[var(--ui-border)] bg-[var(--surface)] py-1 shadow-xl sm:left-5">
          <p className="px-3 pb-1 pt-1.5 text-[10px] font-bold uppercase tracking-wider text-[var(--muted-foreground)]">People in this conversation</p>
          {mentionMatches.map((person, index) => (
            <button key={person.id} type="button" role="option" aria-selected={index === mention.index}
              onMouseDown={(event) => { event.preventDefault(); pickMention(person.display_name) }}
              className={cn('flex w-full items-center gap-2.5 px-3 py-2 text-left text-sm', index === mention.index ? 'bg-[var(--primary-soft)]' : 'hover:bg-[var(--surface-muted)]')}>
              <Avatar src={person.avatar_url} name={person.display_name} size={24} status={person.status} />
              <span className="min-w-0 flex-1 truncate font-medium text-[var(--foreground)]">{person.display_name}</span>
              <span className="truncate text-xs text-[var(--muted-foreground)]">{person.job_title}</span>
            </button>
          ))}
        </div>
      )}
      {error && <p role="alert" className="text-xs text-red-500 mb-1 px-1 whitespace-pre-wrap">{error}</p>}
      {nearLimit && !error && (
        <p className={cn('text-xs mb-1 px-1 text-right', overLimit ? 'text-red-500' : 'text-[var(--muted-foreground)]')}>
          {bodyLen.toLocaleString()} / {MAX_MESSAGE_LENGTH.toLocaleString()}
        </p>
      )}

      <div
        className={cn(
          'rounded-2xl border bg-[var(--surface)] transition-all overflow-hidden',
          isDragging ? 'border-[#3589FA] bg-blue-50/30' : 'border-[var(--ui-border)] shadow-sm focus-within:border-[#3589FA] focus-within:shadow-[0_0_0_3px_rgba(53,137,250,0.12)]'
        )}
        onDragOver={handleDragOver}
        onDragLeave={handleDragLeave}
        onDrop={handleDrop}
        onKeyDownCapture={handlePickerKeyDown}
        onPointerDownCapture={() => { pickerSelectionRef.current = false }}
      >
        {/* Formatting toolbar */}
        {preferences.markdownHelp && <div className="flex items-center gap-0.5 px-2 sm:px-3 pt-2 pb-1.5 border-b border-[var(--ui-border)] overflow-x-auto" style={{ scrollbarWidth: 'none' }}>
          <FmtBtn title="Bold (Ctrl+B)" active={active.bold} onClick={() => format('bold')}><Bold size={14} /></FmtBtn>
          <FmtBtn title="Italic (Ctrl+I)" active={active.italic} onClick={() => format('italic')}><Italic size={14} /></FmtBtn>
          <FmtBtn title="Strikethrough (Ctrl+Shift+X)" active={active.strikeThrough} onClick={() => format('strikeThrough')}><Strikethrough size={14} /></FmtBtn>
          <Sep />
          <FmtBtn title="Link" active={linkOpen} onClick={openLink}><Link2 size={14} /></FmtBtn>
          <FmtBtn title="Numbered list" active={active.insertOrderedList} onClick={() => format('insertOrderedList')}><ListOrdered size={14} /></FmtBtn>
          <FmtBtn title="Bulleted list" active={active.insertUnorderedList} onClick={() => format('insertUnorderedList')}><List size={14} /></FmtBtn>
          <Sep />
          <FmtBtn title="Code" active={active.code} onClick={toggleInlineCode}><Code size={14} /></FmtBtn>
          <FmtBtn title="Code block" active={active.pre} onClick={() => format('pre')}><FileText size={14} /></FmtBtn>
          <FmtBtn title="Quote" active={active.blockquote} onClick={() => format('blockquote')}><Quote size={14} /></FmtBtn>
        </div>}
        {linkOpen && (
          <div className="flex items-center gap-2 border-b border-[var(--ui-border)] px-3 py-2">
            <Link2 size={14} className="flex-shrink-0 text-[var(--muted-foreground)]" />
            <input
              autoFocus
              value={linkUrl}
              onChange={(event) => setLinkUrl(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') { event.preventDefault(); applyLink() }
                if (event.key === 'Escape') { event.preventDefault(); setLinkOpen(false); restoreSelection() }
              }}
              placeholder="Paste or type a link"
              className="min-w-0 flex-1 bg-transparent text-[13px] text-[var(--foreground)] placeholder-[#9CA3AF] focus:outline-none"
            />
            <button type="button" onClick={() => { setLinkOpen(false); restoreSelection() }} className="h-7 rounded-md px-2 text-xs font-semibold text-[var(--muted-foreground)] hover:bg-[var(--surface-muted)]">Cancel</button>
            <button type="button" onClick={applyLink} disabled={!linkUrl.trim()} className="h-7 rounded-md bg-[var(--primary)] px-3 text-xs font-bold text-white disabled:opacity-50">Add link</button>
          </div>
        )}

        {/* ── File previews (shows BEFORE sending — like Slack/WhatsApp) ── */}
        {pendingFiles.length > 0 && (
          <div className="flex flex-wrap gap-2 px-3 pt-2.5">
            {pendingFiles.map((file, idx) => {
              const preview = pendingPreviews.get(file)
              const isImg = isImageMime(file.type)
              return (
                <div key={idx} className="relative group/preview">
                  {isImg && preview ? (
                    /* Image thumbnail */
                    <div className="w-[80px] h-[80px] rounded-lg overflow-hidden border border-[var(--ui-border)] bg-[var(--surface-subtle)]">
                      {/* Local blob preview cannot be optimized by next/image. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={preview} alt={file.name} className="w-full h-full object-cover" />
                      {uploadingSet.has(file) && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black/30 rounded-lg">
                          <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        </div>
                      )}
                    </div>
                  ) : file.type.startsWith('audio/') && preview ? (
                    <div className="rounded-xl border border-[var(--ui-border)] bg-[var(--surface-subtle)] p-2">
                      <p className="mb-1 max-w-[240px] truncate text-[11px] text-[var(--muted-foreground)]">{file.name}</p>
                      <audio controls preload="metadata" src={preview} aria-label={`Preview ${file.name}`} className="h-9 max-w-[240px]" />
                    </div>
                  ) : (
                    /* File card */
                    <div className="flex items-center gap-2 h-[52px] px-3 rounded-xl border border-[var(--ui-border)] bg-[var(--surface-subtle)] min-w-0 max-w-[180px]">
                      <div className="w-8 h-8 rounded-lg bg-[var(--primary-soft)] flex items-center justify-center flex-shrink-0">
                        {uploadingSet.has(file)
                          ? <div className="w-4 h-4 border-2 border-[#3589FA] border-t-transparent rounded-full animate-spin" />
                          : <FileText size={15} className="text-[var(--link)]" />
                        }
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[11px] font-medium text-[var(--foreground)] truncate">{file.name}</p>
                        <p className="text-[10px] text-[var(--muted-foreground)]">{uploadingSet.has(file) ? 'Uploading…' : formatFileSize(file.size)}</p>
                      </div>
                    </div>
                  )}
                  {/* Remove button */}
                  <button
                    type="button"
                    aria-label={`Remove ${file.name}`}
                    disabled={isSending}
                    onClick={() => removeFile(idx)}
                    className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-[#374151] text-white flex items-center justify-center opacity-0 group-hover/preview:opacity-100 focus-visible:opacity-100 transition-opacity shadow disabled:cursor-not-allowed"
                  >
                    <X size={10} />
                  </button>
                  {/* Filename tooltip on image */}
                  {isImg && (
                    <p className="mt-0.5 text-[10px] text-[var(--muted-foreground)] max-w-[80px] truncate text-center">{file.name}</p>
                  )}
                </div>
              )
            })}
            {/* Add more files */}
            <button
              type="button"
              data-file-picker
              onClick={() => fileInputRef.current?.click()}
              className="w-[52px] h-[52px] rounded-xl border-2 border-dashed border-[var(--control-border)] flex items-center justify-center text-[var(--muted-foreground)] hover:border-[#3589FA] hover:text-[var(--link)] transition-colors"
            >
              <Plus size={18} />
            </button>
          </div>
        )}

        {/* Text input area */}
        {voiceBusy && (
          <div className="flex items-center gap-3 px-4 py-3">
            <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse flex-shrink-0" />
            <span role="status" className="text-sm text-[var(--foreground)] font-medium">{isRecording ? `Recording… ${formatSeconds(voice.seconds)}` : voice.phase === 'starting' ? 'Waiting for microphone…' : 'Preparing voice note…'}</span>
            {isRecording && <span className="text-xs text-[var(--muted-foreground)]">Click the mic icon to stop</span>}
            <button type="button" onClick={voice.cancel} className="text-xs text-red-500">Cancel recording</button>
          </div>
        )}
          <div
            ref={editorRef}
            hidden={voiceBusy}
            role="textbox"
            aria-multiline="true"
            aria-label={placeholder ?? 'Message'}
            contentEditable
            suppressContentEditableWarning
            data-placeholder={placeholder ?? 'Message…'}
            onInput={handleInput}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
            onKeyUp={refreshActive}
            onMouseUp={refreshActive}
            onBlur={() => setMention(null)}
            className="message-editor w-full overflow-y-auto px-4 py-2.5 text-[14px] leading-relaxed text-[var(--foreground)] focus:outline-none break-words"
            style={{ minHeight: 44, maxHeight: MAX_INPUT_HEIGHT }}
          />

        {/* Bottom toolbar */}
        <div className="flex items-center justify-between px-2 py-1.5">
          <div className="flex items-center gap-0.5">
            {/* Attach */}
            <SecBtn title="Attach files" filePicker onClick={() => fileInputRef.current?.click()}><Paperclip size={15} /></SecBtn>
            <input ref={fileInputRef} type="file" multiple hidden onChange={handleFileChange} />

            {/* Emoji — same backdrop approach as message reactions */}
            <div className="relative">
              <button
                ref={emojiBtnRef}
                type="button"
                title="Emoji"
                onClick={() => setShowEmoji((v) => !v)}
                className="w-7 h-7 flex items-center justify-center rounded text-[var(--muted-foreground)] hover:text-[var(--muted-foreground)] hover:bg-[var(--surface-muted)] transition-colors"
              >
                <Smile size={15} />
              </button>
              {showEmoji && (
                <>
                  <div className="fixed inset-0 z-[199]" onClick={() => setShowEmoji(false)} />
                  <div
                    ref={emojiRef}
                    className="absolute bottom-full left-0 mb-2 z-[200]"
                    onMouseDown={(e) => e.stopPropagation()}
                  >
                    <EmojiPicker onEmojiClick={handleEmojiSelect} height={340} width={300} />
                  </div>
                </>
              )}
            </div>

            {/* @ mention */}
            <SecBtn title="Mention someone" onClick={() => { insertText('@'); updateMention() }}>
              <AtSign size={14} />
            </SecBtn>


            {/* Voice */}
            <button
              type="button"
              title={isRecording ? 'Stop recording' : 'Record voice note'}
              aria-label={isRecording ? 'Stop recording' : 'Record voice note'}
              disabled={isSending || !profile?.id || voice.phase === 'starting' || voice.phase === 'stopping'}
              onClick={() => { if (isRecording) voice.stop(); else void voice.start() }}
              className={cn(
                'w-7 h-7 flex items-center justify-center rounded transition-colors',
                isRecording ? 'bg-red-100 text-red-500 hover:bg-red-200' : 'text-[var(--muted-foreground)] hover:text-[var(--muted-foreground)] hover:bg-[var(--surface-muted)]'
              )}
            >
              {isRecording ? <MicOff size={14} /> : <Mic size={14} />}
            </button>
          </div>

          <div className="flex items-center gap-1">
          <div className="relative">
            <button type="button" onClick={() => { setScheduleMin(new Date(Date.now() + 60000).toISOString().slice(0,16)); setScheduleOpen((value) => !value) }} disabled={!body.trim() || pendingFiles.length > 0} title="Schedule message" className="flex h-8 w-8 items-center justify-center rounded-lg text-[var(--muted-foreground)] hover:bg-[var(--surface-muted)] hover:text-[var(--link)] disabled:cursor-not-allowed disabled:opacity-40"><Clock size={14}/></button>
            {scheduleOpen && <div className="absolute bottom-11 right-0 z-[210] w-72 rounded-xl border border-[var(--ui-border)] bg-[var(--surface)] p-3 shadow-xl"><p className="mb-2 text-xs font-bold text-[var(--foreground)]">Schedule message</p><input type="datetime-local" value={scheduleFor} min={scheduleMin} onChange={(event) => setScheduleFor(event.target.value)} className="h-9 w-full rounded-lg border border-[var(--control-border)] px-2 text-xs text-[var(--foreground)]"/><div className="mt-3 flex justify-end gap-2"><button type="button" onClick={() => setScheduleOpen(false)} className="h-8 rounded-lg px-3 text-xs font-semibold text-[var(--muted-foreground)]">Cancel</button><button type="button" onClick={() => void handleSchedule()} disabled={!scheduleFor || isSending} className="h-8 rounded-lg bg-[var(--primary)] px-3 text-xs font-bold text-white disabled:opacity-50">Schedule</button></div></div>}
          </div>

          {/* Send */}
          <button
            type="button"
            onClick={() => void handleSend()}
            disabled={!canSend}
            title={preferences.enterToSend ? 'Send (Enter)' : 'Send (Ctrl+Enter)'}
            className={cn(
              'w-8 h-8 flex items-center justify-center rounded-lg transition-all',
              canSend
                ? 'bg-[var(--primary)] text-white hover:bg-[var(--primary-hover)] shadow-sm'
                : 'text-[var(--muted-foreground)] cursor-not-allowed'
            )}
          >
            <Send size={14} className={canSend ? 'translate-x-px' : ''} />
          </button>
          </div>
        </div>
      </div>
    </div>
  )
}

function FmtBtn({ title, onClick, active, children }: { title: string; onClick: () => void; active?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" title={title} aria-label={title} aria-pressed={!!active} onMouseDown={(event) => event.preventDefault()} onClick={onClick}
      className={cn('w-7 h-7 flex items-center justify-center rounded-md transition-colors', active ? 'bg-[var(--primary-soft)] text-[var(--link)]' : 'text-[var(--muted-foreground)] hover:text-[var(--link)] hover:bg-[var(--primary-soft)]')}>
      {children}
    </button>
  )
}
function SecBtn({ title, onClick, children, filePicker }: { title: string; onClick: () => void; children: React.ReactNode; filePicker?: boolean }) {
  return (
    <button type="button" title={title} onClick={onClick} data-file-picker={filePicker || undefined}
      className="w-7 h-7 flex items-center justify-center rounded text-[var(--muted-foreground)] hover:text-[var(--muted-foreground)] hover:bg-[var(--surface-muted)] transition-colors">
      {children}
    </button>
  )
}
function Sep() { return <div className="w-px h-4 bg-[var(--ui-border)] mx-0.5 flex-shrink-0" /> }
