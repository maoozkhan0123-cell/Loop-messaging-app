'use client'

import { useState } from 'react'
import { X, Upload, File, Image as ImageIcon, Loader2, AlertCircle } from 'lucide-react'
import { createClient } from '@/lib/supabase/client'
import { useQueryClient } from '@tanstack/react-query'
import { formatFileSize, isImageMime } from '@/lib/utils'
import { MAX_MESSAGE_FILE_SIZE_BYTES, MAX_MESSAGE_FILE_SIZE_MB } from '@/lib/uploadLimits'

interface FileUploadProps {
  channelId: string
  destinationLabel: string
  files: File[]
  onClose: () => void
  onComplete: () => void
  onBusyChange?: (busy: boolean) => void
}

interface UploadState {
  file: File
  progress: number
  status: 'pending' | 'uploading' | 'done' | 'error'
  error?: string
}

export function FileUpload({ channelId, destinationLabel, files, onClose, onComplete, onBusyChange }: FileUploadProps) {
  const supabase = createClient()
  const queryClient = useQueryClient()
  const [uploads, setUploads] = useState<UploadState[]>(
    files.map((f) => ({ file: f, progress: 0, status: 'pending' }))
  )
  const [message, setMessage] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [partialComplete, setPartialComplete] = useState(false)

  const handleUpload = async () => {
    setIsSubmitting(true)
    onBusyChange?.(true)
    setSubmitError(null)

    try {
      const oversized = files.find((file) => file.size > MAX_MESSAGE_FILE_SIZE_BYTES)
      if (oversized) throw new Error(`${oversized.name} is larger than the ${MAX_MESSAGE_FILE_SIZE_MB} MB upload limit.`)
      const blockedExtensions = ['exe', 'msi', 'bat', 'cmd', 'com', 'scr', 'ps1', 'vbs', 'jar']
      const unsafe = files.find((file) => blockedExtensions.includes(file.name.split('.').pop()?.toLowerCase() ?? ''))
      if (unsafe) throw new Error(`${unsafe.name} is not an allowed file type.`)
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) throw new Error('Not authenticated')
      // Use the send_message RPC (same as MessageInput) — handles membership
      // check and last_read_at bump atomically via SECURITY DEFINER
      const { data: messageId, error: msgError } = await supabase.rpc('send_message', {
        p_channel_id: channelId,
        p_body: message.trim() || null,
        p_parent_id: null,
      })

      if (msgError) throw new Error(msgError.message)
      if (!messageId) throw new Error('Message was not created')

      let successfulUploads = 0
      let failedUploads = 0
      // Upload each file to Storage then insert attachment record
      for (let i = 0; i < files.length; i++) {
        const file = files[i]
        const objectKey = `${user.id}/${channelId}/${crypto.randomUUID()}_${file.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`

        setUploads((prev) =>
          prev.map((u, idx) => (idx === i ? { ...u, status: 'uploading' } : u))
        )

        const { error: uploadError } = await supabase.storage
          .from('attachments')
          .upload(objectKey, file, { upsert: false })

        if (uploadError) {
          failedUploads += 1
          setUploads((prev) =>
            prev.map((u, idx) =>
              idx === i ? { ...u, status: 'error', error: uploadError.message } : u
            )
          )
          continue
        }

        const { error: attachError } = await supabase.from('attachments').insert({
          message_id: messageId,
          uploader_id: user.id,
          object_key: objectKey,
          file_name: file.name,
          mime_type: file.type || null,
          size_bytes: file.size,
        })

        if (attachError) {
          failedUploads += 1
          await supabase.storage.from('attachments').remove([objectKey])
          setUploads((prev) =>
            prev.map((u, idx) =>
              idx === i ? { ...u, status: 'error', error: attachError.message } : u
            )
          )
          continue
        }

        successfulUploads += 1

        setUploads((prev) =>
          prev.map((u, idx) => (idx === i ? { ...u, status: 'done', progress: 100 } : u))
        )
      }

      // Avoid leaving a blank message behind when every file failed.
      if (successfulUploads === 0) {
        const { error: cleanupError } = await supabase.rpc('delete_message', { p_message_id: messageId })
        void queryClient.invalidateQueries({ queryKey: ['messages', channelId] })
        if (cleanupError) throw new Error('No files were uploaded, but the empty message could not be removed. Remove it from the conversation before retrying.')
        throw new Error('No files were uploaded. Nothing was posted to the conversation.')
      }

      queryClient.invalidateQueries({ queryKey: ['messages', channelId] })
      queryClient.invalidateQueries({ queryKey: ['my-files'] })
      queryClient.invalidateQueries({ queryKey: ['channel-files', channelId] })
      if (failedUploads > 0) {
        setSubmitError(`${successfulUploads} file${successfulUploads === 1 ? '' : 's'} uploaded, but ${failedUploads} failed. Close this window and try the failed files again.`)
        setPartialComplete(true)
        return
      }
      onComplete()
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Upload failed')
    } finally {
      setIsSubmitting(false)
      onBusyChange?.(false)
    }
  }

  return (
    <div className="mx-4 mb-3 border border-[var(--ui-border)] rounded-lg bg-[var(--surface)] overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-3 py-2 bg-[var(--surface-subtle)] border-b border-[var(--ui-border)]">
        <span className="text-sm font-medium text-[var(--foreground)]">
          Upload {files.length} file{files.length !== 1 ? 's' : ''}
        </span>
        <button type="button" onClick={onClose} disabled={isSubmitting} aria-label="Close upload" className="p-1 rounded hover:bg-[var(--surface-muted)] text-[var(--muted-foreground)] disabled:opacity-50">
          <X size={14} />
        </button>
      </div>
      <div className="border-b border-[var(--ui-border)] bg-[var(--surface-subtle)] px-3 py-2 text-xs text-[var(--secondary-foreground)]">Sharing in <strong className="text-[var(--foreground)]">{destinationLabel}</strong></div>

      {/* Error banner */}
      {submitError && (
        <div className="flex items-center gap-2 px-3 py-2 bg-red-50 border-b border-red-100">
          <AlertCircle size={14} className="text-red-500 flex-shrink-0" />
          <p className="text-xs text-red-600">{submitError}</p>
        </div>
      )}

      {/* File list */}
      <div className="p-3 space-y-2 max-h-48 overflow-y-auto">
        {uploads.map((upload, i) => (
          <div key={i} className="flex items-center gap-3">
            {isImageMime(upload.file.type) ? (
              <ImageIcon size={16} className="text-[var(--link)] flex-shrink-0" />
            ) : (
              <File size={16} className="text-[var(--muted-foreground)] flex-shrink-0" />
            )}
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium text-[var(--foreground)] truncate">{upload.file.name}</p>
              <p className="text-[10px] text-[var(--muted-foreground)]">{formatFileSize(upload.file.size)}</p>
              {upload.error && <p className="text-[10px] text-red-500">{upload.error}</p>}
            </div>
            <div className="flex-shrink-0">
              {upload.status === 'uploading' && <Loader2 size={14} className="animate-spin text-[var(--link)]" />}
              {upload.status === 'done' && <span className="text-[#22C55E] text-xs">✓</span>}
              {upload.status === 'error' && <span className="text-red-500 text-xs">✗</span>}
            </div>
          </div>
        ))}
      </div>

      {/* Message */}
      <div className="px-3 pb-2">
        <input
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Add a message (optional)"
          className="w-full px-2 py-1.5 text-sm border border-[var(--ui-border)] rounded focus:outline-none focus:border-[#3589FA]"
        />
      </div>

      {/* Actions */}
      <div className="flex justify-end gap-2 px-3 pb-3">
        <button
          type="button"
          onClick={partialComplete ? onComplete : onClose}
          disabled={isSubmitting}
          className="px-3 h-7 text-xs border border-[var(--ui-border)] rounded text-[var(--muted-foreground)] hover:bg-[var(--surface-subtle)] transition-colors"
        >
          {partialComplete ? 'Done' : 'Cancel'}
        </button>
        <button
          type="button"
          onClick={handleUpload}
          disabled={isSubmitting || partialComplete}
          className="px-3 h-7 text-xs bg-[var(--primary)] text-white rounded hover:bg-[var(--primary-hover)] transition-colors disabled:opacity-50 flex items-center gap-1.5"
        >
          {isSubmitting ? <><Loader2 size={12} className="animate-spin" /> Uploading...</> : <><Upload size={12} /> Upload</>}
        </button>
      </div>
    </div>
  )
}
