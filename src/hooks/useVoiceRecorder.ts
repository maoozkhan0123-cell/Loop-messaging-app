'use client'

import { useEffect, useRef, useState } from 'react'

type Recording = { recorder: MediaRecorder; stream: MediaStream; chunks: Blob[]; cancelled: boolean }

export function useVoiceRecorder(onFile: (file: File) => void, onError: (message: string | null) => void) {
  const [phase, setPhase] = useState<'idle' | 'starting' | 'recording' | 'stopping'>('idle')
  const [seconds, setSeconds] = useState(0)
  const recording = useRef<Recording | null>(null)
  const request = useRef(0)
  const starting = useRef(false)
  const callbacks = useRef({ onFile, onError })
  useEffect(() => { callbacks.current = { onFile, onError } }, [onFile, onError])

  useEffect(() => {
    if (phase !== 'recording') return
    const timer = setInterval(() => setSeconds(value => value + 1), 1000)
    return () => clearInterval(timer)
  }, [phase])

  useEffect(() => () => {
    request.current++
    starting.current = false
    const current = recording.current
    recording.current = null
    if (current) {
      current.cancelled = true
      if (current.recorder.state !== 'inactive') current.recorder.stop()
      current.stream.getTracks().forEach(track => track.stop())
    }
  }, [])

  async function start() {
    if (starting.current || recording.current) return
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      callbacks.current.onError('Voice notes need microphone support. Open Loop in an updated browser or desktop app.')
      return
    }
    const id = ++request.current
    starting.current = true
    setPhase('starting')
    callbacks.current.onError(null)
    let stream: MediaStream | undefined
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (request.current !== id) {
        stream.getTracks().forEach(track => track.stop())
        return
      }
      const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/ogg']
        .find(type => MediaRecorder.isTypeSupported(type))
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      const current: Recording = { recorder, stream, chunks: [], cancelled: false }
      recording.current = current
      recorder.ondataavailable = event => { if (event.data.size) current.chunks.push(event.data) }
      recorder.onstop = () => {
        stream!.getTracks().forEach(track => track.stop())
        if (current.cancelled || request.current !== id) return
        recording.current = null
        setPhase('idle')
        const type = (recorder.mimeType || current.chunks[0]?.type || '').split(';')[0].trim()
        const extensions: Record<string, string> = { 'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/mpeg': 'mp3' }
        const blob = new Blob(current.chunks, { type })
        if (!blob.size || !extensions[type]) {
          callbacks.current.onError('No usable audio was recorded. Please try recording again.')
          return
        }
        callbacks.current.onFile(new File([blob], `voice-note-${Date.now()}.${extensions[type]}`, { type }))
      }
      recorder.onerror = () => {
        current.cancelled = true
        if (recorder.state !== 'inactive') recorder.stop()
        stream!.getTracks().forEach(track => track.stop())
        if (request.current !== id) return
        recording.current = null
        setPhase('idle')
        callbacks.current.onError('Recording stopped unexpectedly. Check your microphone and try again.')
      }
      recorder.start(250)
      setSeconds(0)
      setPhase('recording')
    } catch (error) {
      stream?.getTracks().forEach(track => track.stop())
      if (request.current !== id) return
      recording.current = null
      setPhase('idle')
      const name = error && typeof error === 'object' && 'name' in error ? error.name : ''
      callbacks.current.onError(name === 'NotAllowedError' || name === 'SecurityError'
        ? 'Microphone access is blocked. Allow microphone access for Loop in your browser or Windows privacy settings, then try again.'
        : name === 'NotFoundError'
          ? 'No microphone was found. Connect a microphone and try again.'
          : name === 'NotReadableError'
            ? 'The microphone is unavailable or being used by another app. Check it and try again.'
            : 'Could not start recording. Check your microphone and try again.')
    } finally {
      if (request.current === id) starting.current = false
    }
  }

  function stop() {
    const current = recording.current
    if (!current || current.recorder.state !== 'recording') return
    setPhase('stopping')
    current.recorder.stop()
    current.stream.getTracks().forEach(track => track.stop())
  }

  function cancel() {
    request.current++
    starting.current = false
    const current = recording.current
    recording.current = null
    if (current) {
      current.cancelled = true
      if (current.recorder.state !== 'inactive') current.recorder.stop()
      current.stream.getTracks().forEach(track => track.stop())
    }
    setPhase('idle')
    setSeconds(0)
  }

  return { phase, seconds, start, stop, cancel }
}
