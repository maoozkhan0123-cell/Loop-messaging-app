'use client'

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type DragEvent, type HTMLAttributes } from 'react'
import { Paperclip, X } from 'lucide-react'
import { cn } from '@/lib/utils'

type Receiver = (files: File[]) => void
const FileDropContext = createContext<{ register: (receiver: Receiver) => () => void } | null>(null)

export function isFileDrag(data: DataTransfer | null) {
  return !!data && (Array.from(data.types ?? []).includes('Files') || data.files?.length > 0 || Array.from(data.items ?? []).some(item => item.kind === 'file'))
}

function readFiles(data: DataTransfer) {
  let directories = false
  const items = Array.from(data.items ?? []).filter(item => item.kind === 'file')
  const files = items.flatMap(item => {
    if (item.webkitGetAsEntry?.()?.isDirectory) { directories = true; return [] }
    const file = item.getAsFile?.()
    return file ? [file] : []
  })
  return { files: files.length || directories ? files : Array.from(data.files ?? []), directories }
}

export function useChatFileDropTarget(receiver: Receiver) {
  const context = useContext(FileDropContext)
  useEffect(() => context?.register(receiver), [context, receiver])
  return context !== null
}

export function ChatFileDropZone({ children, className, ...props }: HTMLAttributes<HTMLDivElement>) {
  const receiver = useRef<Receiver | null>(null)
  const depth = useRef(0)
  const [drag, setDrag] = useState({ active: false, ready: false })
  const [notice, setNotice] = useState<string | null>(null)
  const register = useCallback((next: Receiver) => {
    receiver.current = next
    setNotice(null)
    return () => { if (receiver.current === next) receiver.current = null }
  }, [])
  const context = useMemo(() => ({ register }), [register])
  const reset = useCallback(() => {
    depth.current = 0
    setDrag(current => current.active || current.ready ? { active: false, ready: false } : current)
  }, [])

  useEffect(() => {
    // File drops outside an upload target must never navigate away from Loop.
    const preventNavigation = (event: globalThis.DragEvent) => {
      if (isFileDrag(event.dataTransfer)) event.preventDefault()
    }
    document.addEventListener('dragover', preventNavigation)
    document.addEventListener('drop', preventNavigation)
    window.addEventListener('dragend', reset)
    window.addEventListener('blur', reset)
    return () => {
      document.removeEventListener('dragover', preventNavigation)
      document.removeEventListener('drop', preventNavigation)
      window.removeEventListener('dragend', reset)
      window.removeEventListener('blur', reset)
    }
  }, [reset])

  const ownsEvent = (event: DragEvent<HTMLDivElement>) => {
    if (!(event.target instanceof Element)) return false
    const dialog = event.target.closest('[role="dialog"]')
    return event.target.closest('[data-chat-file-drop-zone]') === event.currentTarget && (!dialog || dialog.contains(event.currentTarget))
  }
  const clearForNestedZone = (event: DragEvent<HTMLDivElement>) => {
    if (isFileDrag(event.dataTransfer) && !ownsEvent(event)) reset()
  }

  return (
    <FileDropContext.Provider value={context}>
      <div {...props} data-chat-file-drop-zone className={cn('relative', className)}
        onDragEnterCapture={clearForNestedZone}
        onDragOverCapture={clearForNestedZone}
        onDragEnter={event => {
          if (!isFileDrag(event.dataTransfer) || !ownsEvent(event)) return
          event.preventDefault(); event.stopPropagation()
          depth.current++
          setDrag({ active: true, ready: !!receiver.current })
        }}
        onDragOver={event => {
          if (!isFileDrag(event.dataTransfer) || !ownsEvent(event)) return
          event.preventDefault(); event.stopPropagation()
          depth.current = Math.max(1, depth.current)
          const ready = !!receiver.current
          event.dataTransfer.dropEffect = ready ? 'copy' : 'none'
          setDrag(current => current.active && current.ready === ready ? current : { active: true, ready })
        }}
        onDragLeave={event => {
          if (!depth.current) return
          event.stopPropagation()
          depth.current = Math.max(0, depth.current - 1)
          if (!depth.current) reset()
        }}
        onDrop={event => {
          if (!isFileDrag(event.dataTransfer) || !ownsEvent(event)) return
          event.preventDefault(); event.stopPropagation(); reset()
          if (!receiver.current) { setNotice('Open a chat to attach files.'); return }
          const result = readFiles(event.dataTransfer)
          setNotice(result.directories ? 'Please drop individual files instead of folders.' : result.files.length ? null : 'No file was provided. Save the file to your computer, then drag it into Loop.')
          if (result.files.length) receiver.current(result.files)
        }}
      >
        {children}
        {drag.active && <div role="status" className="pointer-events-none absolute inset-1 z-[65] flex items-center justify-center rounded-2xl border-2 border-dashed border-[var(--link)] bg-[var(--surface)]/95 p-5">
          <div className="text-center text-[var(--foreground)]"><Paperclip size={32} className="mx-auto mb-3 text-[var(--link)]" /><p className="text-lg font-semibold">{drag.ready ? 'Drop files to attach to this chat' : 'Open a chat to attach files'}</p><p className="mt-2 text-sm text-[var(--muted-foreground)]">{drag.ready ? 'Review your files, then press Enter or Send. Up to 25 MB per file.' : 'Choose a conversation and drop your files there.'}</p></div>
        </div>}
        {notice && <div role="alert" className="absolute bottom-4 right-4 z-[66] flex max-w-sm items-start gap-3 rounded-xl border border-[var(--ui-border)] bg-[var(--surface-raised)] p-3 text-sm text-[var(--foreground)] shadow-lg"><p>{notice}</p><button type="button" aria-label="Dismiss file drop notice" onClick={() => setNotice(null)}><X size={16} /></button></div>}
      </div>
    </FileDropContext.Provider>
  )
}
