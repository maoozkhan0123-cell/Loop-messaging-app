'use client'

import { useState, type ReactElement } from 'react'
import * as Dialog from '@radix-ui/react-dialog'
import { Download, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react'

interface ImagePreviewProps {
  url: string
  name: string
  children: ReactElement
}

export function ImagePreview({ url, name, children }: ImagePreviewProps) {
  const [zoom, setZoom] = useState(1)
  const [failed, setFailed] = useState(false)

  return (
    <Dialog.Root onOpenChange={() => { setZoom(1); setFailed(false) }}>
      <Dialog.Trigger asChild>{children}</Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[300] bg-black/80" />
        <Dialog.Content className="fixed inset-3 z-[301] flex min-h-0 flex-col overflow-hidden rounded-xl border border-white/15 bg-[#111827] text-white shadow-2xl sm:inset-6">
          <header className="flex flex-wrap items-center gap-2 border-b border-white/15 px-3 py-2 sm:px-4">
            <Dialog.Title className="min-w-0 flex-1 truncate text-sm font-semibold">{name}</Dialog.Title>
            <div className="flex items-center gap-1">
              <button type="button" aria-label="Zoom out" disabled={zoom <= 1} onClick={() => setZoom((value) => Math.max(1, value - 0.5))} className="rounded-lg p-2 hover:bg-white/10 disabled:opacity-30"><ZoomOut size={18} /></button>
              <span aria-live="polite" className="w-12 text-center text-xs">{Math.round(zoom * 100)}%</span>
              <button type="button" aria-label="Zoom in" disabled={zoom >= 3} onClick={() => setZoom((value) => Math.min(3, value + 0.5))} className="rounded-lg p-2 hover:bg-white/10 disabled:opacity-30"><ZoomIn size={18} /></button>
              <button type="button" aria-label="Reset zoom" onClick={() => setZoom(1)} className="rounded-lg p-2 hover:bg-white/10"><RotateCcw size={18} /></button>
              <a href={url} download={name} aria-label={`Download ${name}`} className="rounded-lg p-2 hover:bg-white/10"><Download size={18} /></a>
              <Dialog.Close aria-label="Close image preview" className="rounded-lg p-2 hover:bg-white/10"><X size={20} /></Dialog.Close>
            </div>
          </header>
          <Dialog.Description className="sr-only">Image preview inside chat. Use the zoom controls to enlarge details, scroll to inspect the image, or press Escape to close.</Dialog.Description>
          <div className="min-h-0 flex-1 overflow-auto p-3 sm:p-5">
            {failed ? (
              <p role="alert" className="p-6 text-center text-sm">The image could not be loaded. Close the preview and try again.</p>
            ) : (
              <div className="flex min-h-full items-center justify-center" style={{ width: `${zoom * 100}%`, minHeight: zoom > 1 ? `${zoom * 100}%` : undefined }}>
                {/* Signed attachment URLs must stay intact for private images. */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt={name} onError={() => setFailed(true)} className="block h-auto max-w-full object-contain" style={{ maxHeight: zoom === 1 ? 'calc(100dvh - 160px)' : undefined, width: zoom > 1 ? '100%' : undefined }} />
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
