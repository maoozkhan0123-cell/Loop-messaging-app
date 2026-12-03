import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useVoiceRecorder } from './useVoiceRecorder'

let failConstruction = false
class FakeRecorder {
  static isTypeSupported = vi.fn((type: string) => type === 'audio/webm;codecs=opus')
  static fail = () => {}
  state = 'inactive'
  mimeType: string
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  onerror: (() => void) | null = null
  constructor(_stream: MediaStream, options?: MediaRecorderOptions) {
    if (failConstruction) throw new Error('Recorder unavailable')
    this.mimeType = options?.mimeType ?? 'audio/webm;codecs=opus'
    FakeRecorder.fail = () => this.onerror?.()
  }
  start() { this.state = 'recording' }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob(['voice'], { type: this.mimeType }) })
    this.onstop?.()
  }
}

describe('voice note recording', () => {
  const stopTrack = vi.fn()
  const stream = { getTracks: () => [{ stop: stopTrack }] } as unknown as MediaStream
  const getUserMedia = vi.fn()
  const onFile = vi.fn()
  const onError = vi.fn()
  beforeEach(() => {
    vi.clearAllMocks()
    failConstruction = false
    FakeRecorder.isTypeSupported.mockImplementation(type => type === 'audio/webm;codecs=opus')
    getUserMedia.mockResolvedValue(stream)
    vi.stubGlobal('MediaRecorder', FakeRecorder)
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } })
  })
  afterEach(() => { cleanup(); vi.unstubAllGlobals() })

  it('records, normalizes codec MIME parameters, and releases the microphone on stop', async () => {
    const { result } = renderHook(() => useVoiceRecorder(onFile, onError))
    await act(() => result.current.start())
    expect(getUserMedia).toHaveBeenCalledWith({ audio: true })
    expect(result.current.phase).toBe('recording')
    act(() => result.current.stop())
    expect(result.current.phase).toBe('idle')
    expect(stopTrack).toHaveBeenCalled()
    const file = onFile.mock.calls[0][0] as File
    expect(file.type).toBe('audio/webm')
    expect(file.name).toMatch(/^voice-note-\d+\.webm$/)
    expect(file.size).toBeGreaterThan(0)
  })

  it('uses MP4 when WebM is unsupported', async () => {
    FakeRecorder.isTypeSupported.mockImplementation(type => type === 'audio/mp4')
    const { result } = renderHook(() => useVoiceRecorder(onFile, onError))
    await act(() => result.current.start())
    act(() => result.current.stop())
    expect(onFile.mock.calls[0][0].type).toBe('audio/mp4')
    expect(onFile.mock.calls[0][0].name).toMatch(/\.m4a$/)
  })

  it('discards a cancelled recording and releases the microphone', async () => {
    const { result } = renderHook(() => useVoiceRecorder(onFile, onError))
    await act(() => result.current.start())
    act(() => result.current.cancel())
    expect(stopTrack).toHaveBeenCalled()
    expect(onFile).not.toHaveBeenCalled()
    expect(result.current.phase).toBe('idle')
  })

  it('does not attach a recording after switching conversations', async () => {
    const { result, unmount } = renderHook(() => useVoiceRecorder(onFile, onError))
    await act(() => result.current.start())
    unmount()
    expect(stopTrack).toHaveBeenCalled()
    expect(onFile).not.toHaveBeenCalled()
  })

  it('releases a stream if permission resolves after unmount and prevents duplicate requests', async () => {
    let resolve!: (value: MediaStream) => void
    getUserMedia.mockReturnValue(new Promise<MediaStream>(done => { resolve = done }))
    const { result, unmount } = renderHook(() => useVoiceRecorder(onFile, onError))
    let pending!: Promise<void>
    act(() => { pending = result.current.start(); void result.current.start() })
    expect(getUserMedia).toHaveBeenCalledTimes(1)
    unmount()
    await act(async () => { resolve(stream); await pending })
    expect(stopTrack).toHaveBeenCalled()
    expect(onFile).not.toHaveBeenCalled()
  })

  it('releases the stream when recorder setup fails', async () => {
    failConstruction = true
    const { result } = renderHook(() => useVoiceRecorder(onFile, onError))
    await act(() => result.current.start())
    expect(stopTrack).toHaveBeenCalled()
    expect(result.current.phase).toBe('idle')
    expect(onError).toHaveBeenLastCalledWith(expect.stringContaining('Could not start'))
  })

  it('explains denied microphone permission and permits a retry', async () => {
    getUserMedia.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'))
    const { result } = renderHook(() => useVoiceRecorder(onFile, onError))
    await act(() => result.current.start())
    expect(result.current.phase).toBe('idle')
    expect(onError).toHaveBeenLastCalledWith(expect.stringContaining('Allow microphone'))
    await act(() => result.current.start())
    expect(result.current.phase).toBe('recording')
  })

  it('discards failed recordings instead of attaching partial data', async () => {
    const { result } = renderHook(() => useVoiceRecorder(onFile, onError))
    await act(() => result.current.start())
    act(() => FakeRecorder.fail())
    expect(stopTrack).toHaveBeenCalled()
    expect(onFile).not.toHaveBeenCalled()
    expect(result.current.phase).toBe('idle')
  })
})
