import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Attachment, Message as MessageType } from '@/types/database'
import { Message } from './Message'

const mocks = vi.hoisted(() => ({
  inlineImages: true,
  urlError: false,
  refetch: vi.fn(),
}))
vi.mock('@/hooks/useSignedAttachmentUrl', () => ({ useSignedAttachmentUrl: () => ({ data: 'https://files.supabase.co/private/image.png?token=signed', isLoading: false, isError: mocks.urlError, refetch: mocks.refetch }) }))
vi.mock('@/hooks/useMessages', () => ({ useEditMessage: () => ({ mutateAsync: vi.fn() }), useDeleteMessage: () => ({ mutateAsync: vi.fn() }) }))
vi.mock('@/hooks/useReactions', () => ({ useReactions: () => ({ toggleReaction: { mutate: vi.fn() } }) }))
vi.mock('@/hooks/useProfile', () => ({ useProfile: () => ({ data: { id: 'me', display_name: 'Me' } }) }))
vi.mock('@/hooks/usePreferences', () => ({ usePreferences: () => ({ preferences: { mediaPreview: mocks.inlineImages, attachmentPreview: true } }) }))

const image: Attachment = { id: 'image-1', message_id: 'message-1', uploader_id: 'teammate', object_key: 'private/image.png', file_name: 'screenshot.png', mime_type: 'image/png', size_bytes: 1024, created_at: '2026-12-02T12:00:00Z' }
function setup(attachment = image) {
  const message = { id: 'message-1', channel_id: 'channel-1', user_id: 'teammate', body: null, created_at: '2026-12-02T12:00:00Z', deleted_at: null, attachments: [attachment], reactions: [] } as unknown as MessageType
  return render(<Message message={message} channelId="channel-1" currentUserId="me" showHeader={false} />)
}

describe('chat image attachment preview', () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.inlineImages = true; mocks.urlError = false })
  afterEach(cleanup)

  it('opens the thumbnail inside chat using its private signed URL instead of a download link', async () => {
    setup()
    const trigger = screen.getByRole('button', { name: 'Preview screenshot.png' })
    expect(trigger.tagName).toBe('BUTTON')
    fireEvent.click(within(trigger).getByText('Preview'))
    const dialog = await screen.findByRole('dialog', { name: 'screenshot.png' })
    expect(dialog).toHaveAccessibleDescription(/Image preview inside chat/)
    expect(within(dialog).getByRole('img', { name: 'screenshot.png' })).toHaveAttribute('src', 'https://files.supabase.co/private/image.png?token=signed')
    expect(within(dialog).getByRole('link', { name: 'Download screenshot.png' })).toHaveAttribute('download', 'screenshot.png')
  })

  it('closes the preview and restores focus to the thumbnail', async () => {
    setup()
    const trigger = screen.getByRole('button', { name: 'Preview screenshot.png' })
    fireEvent.click(trigger)
    fireEvent.click(await screen.findByRole('button', { name: 'Close image preview' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(trigger).toHaveFocus()
  })

  it('supports Escape to close the viewer', async () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Preview screenshot.png' }))
    await screen.findByRole('dialog')
    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('enlarges details and resets zoom when another preview is opened', async () => {
    setup()
    const trigger = screen.getByRole('button', { name: 'Preview screenshot.png' })
    fireEvent.click(trigger)
    fireEvent.click(await screen.findByRole('button', { name: 'Zoom in' }))
    expect(screen.getByText('150%')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reset zoom' }))
    expect(screen.getByText('100%')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    fireEvent.click(screen.getByRole('button', { name: 'Close image preview' }))
    fireEvent.click(trigger)
    expect(await screen.findByText('100%')).toBeInTheDocument()
  })

  it('offers a manual image preview when inline thumbnails are disabled', async () => {
    mocks.inlineImages = false
    setup()
    expect(screen.queryByRole('img', { name: 'screenshot.png' })).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Preview screenshot.png' }))
    expect(await screen.findByRole('dialog', { name: 'screenshot.png' })).toBeVisible()
  })

  it('shows an error if the full image cannot load', async () => {
    setup()
    fireEvent.click(screen.getByRole('button', { name: 'Preview screenshot.png' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.error(within(dialog).getByRole('img'))
    expect(within(dialog).getByRole('alert')).toHaveTextContent('The image could not be loaded.')
  })

  it('offers retry for a failed signed URL instead of leaving an endless loading placeholder', () => {
    mocks.urlError = true
    setup()
    expect(screen.getByRole('alert')).toHaveTextContent('file preview unavailable')
    fireEvent.click(screen.getByRole('button', { name: 'Retry preview' }))
    expect(mocks.refetch).toHaveBeenCalledOnce()
  })
})
