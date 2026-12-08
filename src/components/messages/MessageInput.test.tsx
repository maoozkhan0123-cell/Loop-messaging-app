import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MessageInput } from './MessageInput'
import { ChatFileDropZone } from './ChatFileDropZone'

const mocks = vi.hoisted(() => ({
  upload: vi.fn(),
  remove: vi.fn(),
  insert: vi.fn(),
  rpc: vi.fn(),
  getUser: vi.fn(),
  preferences: { enterToSend: true, markdownHelp: false },
  profile: { id: 'user-1', display_name: 'Test User' },
}))

vi.mock('@/lib/supabase/client', () => {
  const client = {
    rpc: mocks.rpc,
    from: () => ({ insert: mocks.insert, select: () => ({ eq: async () => ({ data: [], error: null }) }) }),
    storage: { from: () => ({ upload: mocks.upload, remove: mocks.remove }) },
    auth: { getUser: mocks.getUser },
  }
  return { createClient: () => client }
})
vi.mock('@/hooks/useProfiles', () => ({ useAllProfiles: () => ({ data: [] }) }))
vi.mock('@/hooks/useTypingIndicator', () => ({ useTypingIndicator: () => ({ sendTyping: vi.fn() }) }))
vi.mock('@/hooks/useProfile', () => ({ useProfile: () => ({ data: mocks.profile }) }))
vi.mock('@/hooks/usePreferences', () => ({ usePreferences: () => ({ preferences: mocks.preferences }) }))
vi.mock('@/hooks/useMessages', async (importOriginal) => ({ ...await importOriginal<object>(), bumpThreadReplyCount: vi.fn() }))
vi.mock('emoji-picker-react', () => ({ default: () => null }))

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

function changeText(input: HTMLElement, value: string) { input.textContent = value; fireEvent.input(input) }

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(['messages', 'channel-1', null], { pages: [[]], pageParams: [null] })
  const view = render(<QueryClientProvider client={client}><MessageInput channelId="channel-1" /></QueryClientProvider>)
  const input = screen.getByRole('textbox')
  const attach = (file: File) => {
    screen.getByTitle('Attach files').focus()
    fireEvent.change(view.container.querySelector('input[type="file"]')!, { target: { files: [file] } })
  }
  const switchConversation = (channelId: string, parentId?: string) => view.rerender(
    <QueryClientProvider client={client}><MessageInput channelId={channelId} parentId={parentId} /></QueryClientProvider>,
  )
  return { ...view, input, attach, client, switchConversation }
}

describe('message composer keyboard and attachment sending', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
    Object.defineProperty(document, 'queryCommandValue', { configurable: true, value: vi.fn(() => '') })
    Object.defineProperty(document, 'queryCommandState', { configurable: true, value: vi.fn(() => false) })
    mocks.preferences.enterToSend = true
    mocks.upload.mockResolvedValue({ error: null })
    mocks.remove.mockResolvedValue({ error: null })
    mocks.insert.mockResolvedValue({ error: null })
    mocks.rpc.mockResolvedValue({ data: 'message-1', error: null })
    mocks.getUser.mockResolvedValue({ data: { user: { id: 'user-1' } }, error: null })
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: vi.fn(() => 'blob:preview') })
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: vi.fn() })
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0))
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it.each(['history', 'composer'])('attaches a file dropped on the %s once and sends it using Enter', async area => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(<QueryClientProvider client={client}><ChatFileDropZone><p>Conversation history</p><MessageInput channelId="channel-1" /></ChatFileDropZone></QueryClientProvider>)
    const input = screen.getByRole('textbox')
    const file = new File(['report'], 'dragged-report.pdf', { type: 'application/pdf' })
    fireEvent.drop(area === 'history' ? screen.getByText('Conversation history') : input, { dataTransfer: { types: ['Files'], files: [file] } })
    await waitFor(() => expect(input).toHaveFocus())
    expect(screen.getAllByRole('button', { name: 'Remove dragged-report.pdf' })).toHaveLength(1)
    expect(mocks.upload).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove dragged-report.pdf' })).not.toBeInTheDocument())
  })

  it('preserves draft text while recording and sends the reviewed voice note with Enter', async () => {
    const stopTrack = vi.fn()
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
      getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: stopTrack }] }),
    } })
    class Recorder {
      static isTypeSupported(type: string) { return type === 'audio/webm;codecs=opus' }
      state = 'inactive'
      mimeType = 'audio/webm;codecs=opus'
      ondataavailable: ((event: { data: Blob }) => void) | null = null
      onstop: (() => void) | null = null
      start() { this.state = 'recording' }
      stop() {
        this.state = 'inactive'
        this.ondataavailable?.({ data: new Blob(['recorded audio']) })
        this.onstop?.()
      }
    }
    vi.stubGlobal('MediaRecorder', Recorder)
    const { input } = setup()
    changeText(input, 'Listen to this')
    fireEvent.click(screen.getByRole('button', { name: 'Record voice note' }))
    await screen.findByRole('button', { name: 'Stop recording' })
    expect(input).not.toBeVisible()
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(mocks.rpc).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Stop recording' }))
    await waitFor(() => expect(input).toBeVisible())
    expect(input.textContent).toBe('Listen to this')
    expect(screen.getByLabelText(/^Preview voice-note-/)).toHaveAttribute('controls')
    expect(stopTrack).toHaveBeenCalled()
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(mocks.rpc).toHaveBeenCalledTimes(1))
    expect(mocks.upload.mock.calls[0][1].type).toBe('audio/webm')
  })

  it('returns focus to the message box after choosing a file', async () => {
    const { input, attach } = setup()
    attach(new File(['report'], 'report.pdf', { type: 'application/pdf' }))
    await waitFor(() => expect(input).toHaveFocus())
  })

  it('sends an attachment when Windows returns focus to the picker button after the editor was focused', async () => {
    const { input, attach } = setup()
    attach(new File(['video'], 'video.mp4', { type: 'video/mp4' }))
    await waitFor(() => expect(input).toHaveFocus())
    const picker = screen.getByTitle('Attach files')
    picker.focus()
    expect(fireEvent.keyDown(picker, { key: 'Enter' })).toBe(false)
    await waitFor(() => expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ file_name: 'video.mp4' })))
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
  })

  it('uses Ctrl+Enter when the picker regains focus and Enter-to-send is disabled', async () => {
    mocks.preferences.enterToSend = false
    const { input, attach } = setup()
    attach(new File(['video'], 'video.mp4', { type: 'video/mp4' }))
    await waitFor(() => expect(input).toHaveFocus())
    const picker = screen.getByTitle('Attach files')
    picker.focus()
    fireEvent.keyDown(picker, { key: 'Enter' })
    expect(mocks.rpc).not.toHaveBeenCalled()
    picker.focus()
    fireEvent.keyDown(picker, { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(mocks.insert).toHaveBeenCalledTimes(1))
  })

  it('preserves normal picker activation after the user tabs or clicks back to it', async () => {
    const { input, attach } = setup()
    attach(new File(['video'], 'video.mp4', { type: 'video/mp4' }))
    await waitFor(() => expect(input).toHaveFocus())
    fireEvent.keyDown(input, { key: 'Tab' })
    const picker = screen.getByTitle('Attach files')
    picker.focus()
    expect(fireEvent.keyDown(picker, { key: 'Enter' })).toBe(true)
    expect(mocks.rpc).not.toHaveBeenCalled()
    fireEvent.pointerDown(picker)
    expect(fireEvent.keyDown(picker, { key: 'Enter' })).toBe(true)
  })

  it('does not send when Enter is used on the remove-file control', async () => {
    const { input, attach } = setup()
    attach(new File(['video'], 'video.mp4', { type: 'video/mp4' }))
    await waitFor(() => expect(input).toHaveFocus())
    const remove = screen.getByRole('button', { name: 'Remove video.mp4' })
    remove.focus()
    expect(fireEvent.keyDown(remove, { key: 'Enter' })).toBe(true)
    expect(mocks.rpc).not.toHaveBeenCalled()
  })

  it('sends an attachment without text using Enter, waiting for its upload', async () => {
    const upload = deferred<{ error: null }>()
    mocks.upload.mockReturnValueOnce(upload.promise)
    const { input, attach } = setup()
    attach(new File(['report'], 'report.pdf', { type: 'application/pdf' }))
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(mocks.rpc).not.toHaveBeenCalled()
    await act(async () => upload.resolve({ error: null }))
    await waitFor(() => expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({ file_name: 'report.pdf', message_id: 'message-1' })))
    await waitFor(() => expect(screen.queryByText('report.pdf')).not.toBeInTheDocument())
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
    expect(mocks.rpc).toHaveBeenCalledWith('send_message', expect.objectContaining({ p_body: null }))
  })

  it('keeps Shift+Enter for a newline instead of sending a selected file', async () => {
    const { input, attach } = setup()
    attach(new File(['report'], 'report.pdf', { type: 'application/pdf' }))
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
    await act(async () => {})
    expect(mocks.rpc).not.toHaveBeenCalled()
    expect(screen.getByText('report.pdf')).toBeInTheDocument()
  })

  it('respects the Ctrl+Enter send preference with attachments', async () => {
    mocks.preferences.enterToSend = false
    const { input, attach } = setup()
    attach(new File(['report'], 'report.pdf', { type: 'application/pdf' }))
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(mocks.rpc).not.toHaveBeenCalled()
    fireEvent.keyDown(input, { key: 'Enter', ctrlKey: true })
    await waitFor(() => expect(mocks.insert).toHaveBeenCalledTimes(1))
  })

  it.each([{ isComposing: true }, { keyCode: 229 }, { repeat: true }])('does not send while composing or holding Enter (%j)', async (event) => {
    const { input } = setup()
    changeText(input, 'Draft message')
    fireEvent.keyDown(input, { key: 'Enter', ...event })
    await act(async () => {})
    expect(mocks.rpc).not.toHaveBeenCalled()
    expect(input).toHaveTextContent('Draft message')
  })

  it('preserves the text and selected file after a failed send so Enter can retry', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { message: 'Connection lost' } })
    const { input, attach } = setup()
    attach(new File(['report'], 'report.pdf', { type: 'application/pdf' }))
    changeText(input, 'Please review')
    fireEvent.keyDown(input, { key: 'Enter' })
    await screen.findByText('Connection lost')
    expect(input).toHaveTextContent('Please review')
    expect(screen.getByText('report.pdf')).toBeInTheDocument()
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(mocks.insert).toHaveBeenCalledTimes(1))
    expect(mocks.upload).toHaveBeenCalledTimes(1)
    await waitFor(() => expect(input.textContent).toBe(''))
  })

  it('retains a failed upload and retries it without creating an empty message', async () => {
    mocks.upload.mockRejectedValueOnce(new Error('Network unavailable'))
    const { input, attach } = setup()
    attach(new File(['report'], 'report.pdf', { type: 'application/pdf' }))
    await act(async () => {})
    mocks.upload.mockResolvedValueOnce({ error: { message: 'Upload failed' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await screen.findByText(/report.pdf: upload failed/)
    expect(mocks.rpc).not.toHaveBeenCalled()
    expect(screen.getByText('report.pdf')).toBeInTheDocument()
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(mocks.insert).toHaveBeenCalledTimes(1))
    expect(mocks.upload).toHaveBeenCalledTimes(3)
  })

  it('retains only the failed attachment after a partial send and retries without repeating the text', async () => {
    mocks.insert.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({ error: { message: 'Attachment not saved' } })
    const { input, attach } = setup()
    attach(new File(['first'], 'first.pdf', { type: 'application/pdf' }))
    attach(new File(['second'], 'second.pdf', { type: 'application/pdf' }))
    changeText(input, 'Two reports')
    fireEvent.keyDown(input, { key: 'Enter' })
    await screen.findByText(/second.pdf: Attachment not saved/)
    expect(screen.queryByText('first.pdf')).not.toBeInTheDocument()
    expect(screen.getByText('second.pdf')).toBeInTheDocument()
    expect(input).toHaveTextContent('')
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(mocks.insert).toHaveBeenCalledTimes(3))
    expect(mocks.rpc).toHaveBeenLastCalledWith('send_message', expect.objectContaining({ p_body: null }))
    expect(mocks.upload).toHaveBeenCalledTimes(2)
  })

  it('prevents duplicate sends while the first request is in progress', async () => {
    const send = deferred<{ data: string; error: null }>()
    mocks.rpc.mockReturnValueOnce(send.promise)
    const { input } = setup()
    changeText(input, 'Send once')
    fireEvent.keyDown(input, { key: 'Enter' })
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
    await act(async () => send.resolve({ data: 'message-1', error: null }))
    expect(mocks.rpc).toHaveBeenCalledTimes(1)
  })

  it('preserves edits made while a message is being sent', async () => {
    const send = deferred<{ data: string; error: null }>()
    mocks.rpc.mockReturnValueOnce(send.promise)
    const { input } = setup()
    changeText(input, 'First message')
    fireEvent.keyDown(input, { key: 'Enter' })
    changeText(input, 'Next message')
    await act(async () => send.resolve({ data: 'message-1', error: null }))
    expect(input).toHaveTextContent('Next message')
    expect(sessionStorage.getItem('bysync.draft.channel-1.root')).toBe('Next message')
  })

  it.each(['drop', 'paste'])('focuses the message box after attaching an image by %s', async (method) => {
    const { input } = setup()
    const file = new File(['image'], 'image.png', { type: 'image/png' })
    screen.getByTitle('Attach files').focus()
    if (method === 'drop') fireEvent.drop(input.parentElement!, { dataTransfer: { files: [file] } })
    else fireEvent.paste(input, { clipboardData: { files: [file] } })
    await waitFor(() => expect(input).toHaveFocus())
  })

  it('keeps channel drafts separate and does not carry selected files into another chat', async () => {
    sessionStorage.setItem('bysync.draft.channel-2.root', 'Other conversation')
    const { input, attach, switchConversation } = setup()
    attach(new File(['private'], 'private.pdf', { type: 'application/pdf' }))
    changeText(input, 'First conversation')
    await act(async () => {})
    switchConversation('channel-2')
    expect(screen.getByRole('textbox')).toHaveTextContent('Other conversation')
    expect(screen.queryByText('private.pdf')).not.toBeInTheDocument()
    expect(sessionStorage.getItem('bysync.draft.channel-1.root')).toBe('First conversation')
    expect(sessionStorage.getItem('bysync.draft.channel-2.root')).toBe('Other conversation')
    switchConversation('channel-1')
    expect(screen.getByRole('textbox')).toHaveTextContent('First conversation')
  })

  it('isolates attachment selections and drafts when changing threads in the same channel', async () => {
    const { attach, switchConversation } = setup()
    switchConversation('channel-1', 'thread-1')
    attach(new File(['thread'], 'thread.pdf', { type: 'application/pdf' }))
    changeText(screen.getByRole('textbox'), 'First thread')
    await act(async () => {})
    switchConversation('channel-1', 'thread-2')
    expect(screen.getByRole('textbox')).toHaveTextContent('')
    expect(screen.queryByText('thread.pdf')).not.toBeInTheDocument()
    expect(sessionStorage.getItem('bysync.draft.channel-1.thread-1')).toBe('First thread')
  })

  it('releases the preview URL when an unsent image is removed', async () => {
    const { attach } = setup()
    attach(new File(['image'], 'image.png', { type: 'image/png' }))
    await act(async () => {})
    fireEvent.click(screen.getByRole('button', { name: 'Remove image.png' }))
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview')
    expect(screen.queryByRole('img', { name: 'image.png' })).not.toBeInTheDocument()
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledTimes(1))
  })

  it('releases unsent image previews when the composer unmounts', async () => {
    const { attach, unmount } = setup()
    attach(new File(['image'], 'image.png', { type: 'image/png' }))
    await act(async () => {})
    unmount()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:preview')
  })

  it('does not duplicate a message already received through realtime', async () => {
    const send = deferred<{ data: string; error: null }>()
    mocks.rpc.mockReturnValueOnce(send.promise)
    const { input, client } = setup()
    changeText(input, 'Only once')
    fireEvent.keyDown(input, { key: 'Enter' })
    const realtimeData = { pages: [[{ id: 'message-1', body: 'Only once', attachments: [] }]], pageParams: [null] }
    client.setQueryData(['messages', 'channel-1', null], realtimeData)
    await act(async () => send.resolve({ data: 'message-1', error: null }))
    expect(client.getQueryData(['messages', 'channel-1', null])).toEqual(realtimeData)
  })

  it('keeps a newly sent message on the newest page after older history was loaded', async () => {
    const { input, client } = setup()
    client.setQueryData(['messages', 'channel-1', null], {
      pages: [[{ id: 'recent' }], [{ id: 'older' }]], pageParams: [null, 'cursor'],
    })
    changeText(input, 'Latest message')
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => expect(input).toHaveTextContent(''))
    expect(client.getQueryData(['messages', 'channel-1', null])).toMatchObject({
      pages: [[{ id: 'recent' }, { id: 'message-1', body: 'Latest message' }], [{ id: 'older' }]],
      pageParams: [null, 'cursor'],
    })
  })
})
