import { useCallback, useEffect, useRef, useState } from 'react'
import './App.css'

const desktop = window.lilithDesktop

function pcmToWav(samples, sampleRate) {
  const buffer = new ArrayBuffer(44 + samples.length * 2)
  const view = new DataView(buffer)
  const write = (offset, value) => [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)))
  write(0, 'RIFF'); view.setUint32(4, 36 + samples.length * 2, true); write(8, 'WAVE')
  write(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true)
  view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true)
  write(36, 'data'); view.setUint32(40, samples.length * 2, true)
  for (let i = 0; i < samples.length; i += 1) {
    const value = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(44 + i * 2, value < 0 ? value * 0x8000 : value * 0x7fff, true)
  }
  return new Blob([buffer], { type: 'audio/wav' })
}

function toSpeakableText(text) {
  const cleaned = text
    .replace(/\[([^\]]+)\]\((?:https?:\/\/)?[^)]+\)/g, '$1')
    .replace(/\[\d+\]/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`]/g, '')
  const lines = cleaned.replace(/\r\n?/g, '\n').split('\n')
  let previousWasListItem = false
  const spokenLines = []

  for (const line of lines) {
    const content = line.replace(/^\s{0,3}#{1,6}\s*/, '').trim()
    if (!content) continue
    const isListItem = /^\s*(?:[-*•]|\d+[.)])\s+/.test(content)
    const spokenLine = content.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')
    if (!spokenLine) continue

    if (spokenLines.length) {
      const previous = spokenLines[spokenLines.length - 1]
      // Use a light pause between list entries; paragraph changes stay seamless.
      const separator = previousWasListItem && isListItem && !/[,;:]$/.test(previous) ? ', ' : ' '
      spokenLines[spokenLines.length - 1] = previous.replace(/\s+$/, '') + separator + spokenLine
    } else {
      spokenLines.push(spokenLine)
    }
    previousWasListItem = isListItem
  }

  return spokenLines.join(' ')
    // Pause at parenthetical dashes without changing hyphenated words.
    .replace(/\s+[—–]\s+|\s+--\s+|\s+-\s+/g, ', ')
    .replace(/\s+([,.;!?])/g, '$1')
    .replace(/([,;:])(?:\s*\1)+/g, '$1')
    .replace(/ {2,}/g, ' ')
    .trim()
}

function formatMessageTime(value) {
  if (!value) return ''
  let normalized = value
  // Older SQLite rows used CURRENT_TIMESTAMP in UTC without an offset.
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(normalized)) normalized = `${normalized.replace(' ', 'T')}Z`
  const date = new Date(normalized)
  if (Number.isNaN(date.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-GB', {
    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date)
  const part = (type) => parts.find((item) => item.type === type)?.value || ''
  return `${part('day')} ${part('month')}, ${part('hour')}:${part('minute')}`
}

function Icon({ name }) {
  if (name === 'send') return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m4 12 16-8-5 16-3-7-8-1Zm8 1 8-9" /></svg>
  if (name === 'mic') return <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3m-4 0h8"/></svg>
  if (name === 'attach') return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m8 12.5 7.4-7.4a4 4 0 0 1 5.7 5.7l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2"/><path d="m7.2 16.8 9.2-9.2"/></svg>
  if (name === 'minimize') return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>
  if (name === 'close') return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>
  return <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9M12 7v5l4 2"/></svg>
}

export default function App() {
  const [messages, setMessages] = useState([])
  const [draft, setDraft] = useState('')
  const draftInputRef = useRef(null)
  const [attachments, setAttachments] = useState([])
  const fileInputRef = useRef(null)
  const [wakeEnabled, setWakeEnabled] = useState(false)
  const [startWithWindows, setStartWithWindows] = useState(false)
  const [listenerState, setListenerState] = useState('off')
  const [conversationActive, setConversationActive] = useState(false)
  const conversationRef = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [muted, setMuted] = useState(false)
  const [speaking, setSpeaking] = useState(false)
  const socketRef = useRef(null)
  const voiceSocketRef = useRef(null)
  const voicePendingRef = useRef(false)
  const busyRef = useRef(false)
  const wakeRef = useRef(false)
  const listenerRef = useRef(null)
  const startingRef = useRef(false)
  const speechRef = useRef(false)
  const playbackEndedAtRef = useRef(0)
  const playbackContextRef = useRef(null)
  const playbackSourcesRef = useRef(new Set())
  const playbackAbortRef = useRef(null)
  const speechGenerationRef = useRef(0)
  const [voiceReady, setVoiceReady] = useState(false)

  useEffect(() => {
    const input = draftInputRef.current
    if (!input) return
    input.style.height = 'auto'
    const maxHeight = Math.min(360, Math.floor(window.innerHeight * 0.45))
    input.style.height = `${Math.min(input.scrollHeight, maxHeight)}px`
    input.style.overflowY = input.scrollHeight > maxHeight ? 'auto' : 'hidden'
  }, [draft])

  const setWorking = (value) => { busyRef.current = value; setBusy(value) }
  const setConversation = (value) => {
    conversationRef.current = value
    setConversationActive(value)
  }
  const stopSpeaking = useCallback(() => {
    speechGenerationRef.current += 1
    window.speechSynthesis?.cancel()
    playbackAbortRef.current?.abort()
    playbackAbortRef.current = null
    for (const source of playbackSourcesRef.current) {
      try { source.stop() } catch { /* It may already have ended. */ }
    }
    playbackSourcesRef.current.clear()
    if (playbackContextRef.current && playbackContextRef.current.state !== 'closed') {
      void playbackContextRef.current.close()
    }
    playbackContextRef.current = null
    speechRef.current = false
    playbackEndedAtRef.current = Date.now() + 450
    setSpeaking(false)
  }, [])

  const speak = useCallback((text) => {
    if (muted) return
    const spokenText = toSpeakableText(text)
    if (!spokenText) return
    stopSpeaking()
    const generation = speechGenerationRef.current
    const isCurrentSpeech = () => speechGenerationRef.current === generation
    setSpeaking(true)
    const speakWithKokoro = async () => {
      const abortController = new AbortController()
      playbackAbortRef.current = abortController
      const response = await fetch('http://127.0.0.1:8001/speak/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: spokenText, voice: 'af_bella', speed: 1.0 }),
        signal: abortController.signal,
      })
      if (!response.ok) {
        let detail = 'Bella’s local voice service is unavailable. Check that Docker Desktop is running, then restart Lilith.'
        try { detail = JSON.parse(await response.text()).detail || detail } catch { /* Keep the useful fallback message. */ }
        throw new Error(detail)
      }
      if (!isCurrentSpeech()) return
      if (!response.body) throw new Error('Bella’s speech stream was empty.')
      const AudioContextClass = window.AudioContext || window.webkitAudioContext
      if (!AudioContextClass) throw new Error('This computer does not support streamed audio playback.')
      const audioContext = new AudioContextClass()
      playbackContextRef.current = audioContext
      await audioContext.resume()

      const reader = response.body.getReader()
      const sampleRate = Number(response.headers.get('X-Sample-Rate')) || 24000
      let pendingBytes = new Uint8Array(0)
      let nextStartTime = audioContext.currentTime + 0.05
      let queuedSamples = 0

      while (true) {
        const { value, done } = await reader.read()
        if (done) break
        if (!isCurrentSpeech()) return

        const joined = new Uint8Array(pendingBytes.length + value.length)
        joined.set(pendingBytes)
        joined.set(value, pendingBytes.length)
        const alignedLength = joined.length - (joined.length % Float32Array.BYTES_PER_ELEMENT)
        pendingBytes = joined.slice(alignedLength)
        if (!alignedLength) continue

        const samples = new Float32Array(joined.buffer, joined.byteOffset, alignedLength / Float32Array.BYTES_PER_ELEMENT)
        const audioBuffer = audioContext.createBuffer(1, samples.length, sampleRate)
        audioBuffer.copyToChannel(samples, 0)
        const source = audioContext.createBufferSource()
        source.buffer = audioBuffer
        source.connect(audioContext.destination)
        const startTime = Math.max(nextStartTime, audioContext.currentTime + 0.02)
        source.onended = () => playbackSourcesRef.current.delete(source)
        playbackSourcesRef.current.add(source)
        source.start(startTime)
        nextStartTime = startTime + audioBuffer.duration
        queuedSamples += samples.length
        speechRef.current = true
        playbackEndedAtRef.current = 0
      }

      if (pendingBytes.length) throw new Error('Bella’s speech stream ended mid-sample.')
      if (!queuedSamples) throw new Error('Bella’s speech stream contained no audio.')
      const remainingMs = Math.max(0, (nextStartTime - audioContext.currentTime) * 1000)
      if (remainingMs) await new Promise((resolve) => window.setTimeout(resolve, remainingMs))
      if (!isCurrentSpeech()) return

      speechRef.current = false
      setSpeaking(false)
      playbackEndedAtRef.current = Date.now() + 450
      playbackSourcesRef.current.clear()
      playbackContextRef.current = null
      playbackAbortRef.current = null
      await audioContext.close()
    }
    void speakWithKokoro().catch((error) => {
      if (!isCurrentSpeech()) return
      playbackAbortRef.current?.abort()
      playbackAbortRef.current = null
      for (const source of playbackSourcesRef.current) {
        try { source.stop() } catch { /* It may already have ended. */ }
      }
      playbackSourcesRef.current.clear()
      if (playbackContextRef.current && playbackContextRef.current.state !== 'closed') {
        void playbackContextRef.current.close()
      }
      playbackContextRef.current = null
      speechRef.current = false
      playbackEndedAtRef.current = Date.now() + 450
      setSpeaking(false)
      setError(error instanceof Error ? error.message : 'Bella’s local voice service is unavailable.')
    })
  }, [muted, stopSpeaking])

  const handleReply = useCallback((payload, source = 'chat') => {
    if (source === 'voice' && typeof payload.conversation_active === 'boolean') {
      setConversation(payload.conversation_active)
    }
    if (payload.history) setMessages(payload.history.map((item) => ({ role: item.role, content: item.content, created_at: item.created_at, attachments: item.attachments || [] })))
    if (payload.ignored) {
      voicePendingRef.current = false
      if (payload.wake_word_missed) {
        const heard = typeof payload.transcript === 'string' && payload.transcript.trim()
          ? ` Lilith heard: “${payload.transcript.trim()}”.`
          : ''
        setError(`I heard speech but did not recognize “Wake up”.${heard} Try the Start conversation switch, or say “Wake up” again.`)
      }
      setWorking(false)
      return
    }
    if (payload.error) { if (source === 'voice') voicePendingRef.current = false; setError(payload.error); setWorking(false); return }
    if (payload.wake) desktop?.showWindow()
    if (payload.user || payload.response) {
      setMessages((current) => {
        // Text is shown optimistically when sent; the chat socket echoes it with the reply.
        // Voice messages have no optimistic entry, so they should always be added here.
        const alreadyShown = source === 'chat'
          && payload.user
          && current.at(-1)?.role === 'user'
          && current.at(-1)?.content === payload.user.trim()
        return [
          ...current,
          ...(payload.user && !alreadyShown ? [{ role: 'user', content: payload.user, created_at: new Date().toISOString() }] : []),
          ...(payload.response ? [{ role: 'assistant', content: payload.response, created_at: new Date().toISOString(), sources: payload.sources || [] }] : []),
        ]
      })
      if (payload.response && source === 'voice') speak(payload.response)
      if (payload.response && source === 'chat') speak(payload.response)
    }
    setError('')
    if (source === 'voice') voicePendingRef.current = false
    setWorking(false)
  }, [speak])

  useEffect(() => {
    const ws = new WebSocket('ws://127.0.0.1:8000/ws')
    socketRef.current = ws
    ws.onmessage = (event) => { try { handleReply(JSON.parse(event.data), 'chat') } catch { setError('Lilith sent an unreadable response.') } }
    ws.onerror = () => setError('Could not connect to Lilith’s local assistant service.')
    const voice = new WebSocket('ws://127.0.0.1:8000/voice')
    voice.binaryType = 'arraybuffer'
    voiceSocketRef.current = voice
    voice.onopen = () => setVoiceReady(true)
    voice.onclose = () => setVoiceReady(false)
    voice.onmessage = (event) => { try { handleReply(JSON.parse(event.data), 'voice') } catch { setError('Lilith sent an unreadable voice response.') } }
    voice.onerror = () => setError('Could not connect to local speech recognition.')
    if (desktop) {
      desktop.getSettings().then((settings) => {
        setWakeEnabled(settings.wakeEnabled)
        wakeRef.current = settings.wakeEnabled
        setStartWithWindows(settings.startWithWindows)
      })
      const unsubscribe = desktop.onSettingsChanged((settings) => {
        setWakeEnabled(settings.wakeEnabled)
        wakeRef.current = settings.wakeEnabled
        setStartWithWindows(settings.startWithWindows)
      })
      const unsubscribeWake = desktop.onWakeDetected(() => { void desktop.showWindow() })
      return () => { unsubscribe(); unsubscribeWake(); ws.close(); voice.close() }
    }
    return () => { ws.close(); voice.close() }
  }, [handleReply])

  const stopListener = useCallback(() => {
    if (voiceSocketRef.current?.readyState === WebSocket.OPEN) {
      voiceSocketRef.current.send(JSON.stringify({ type: 'reset' }))
    }
    setConversation(false)
    const current = listenerRef.current
    listenerRef.current = null
    if (current) current.stop()
    setListenerState('off')
    desktop?.setListenerStatus('Microphone is off')
  }, [])

  const startListener = useCallback(async () => {
    if (listenerRef.current || startingRef.current || !wakeRef.current) return
    startingRef.current = true
    setListenerState('starting')
    setError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
      if (!wakeRef.current) { stream.getTracks().forEach((track) => track.stop()); setListenerState('off'); return }
      const context = new AudioContext()
      const source = context.createMediaStreamSource(stream)
      const analyser = context.createAnalyser()
      analyser.fftSize = 1024
      const processor = context.createScriptProcessor(4096, 1, 1)
      const silentOutput = context.createGain()
      silentOutput.gain.value = 0
      source.connect(analyser)
      source.connect(processor)
      processor.connect(silentOutput)
      silentOutput.connect(context.destination)
      const samples = new Float32Array(analyser.fftSize)
      let captured = []
      let capturedFrames = 0
      let preRoll = []
      let voicedFrames = 0
      let isRecording = false
      let candidateSince = 0
      let silenceSince = 0
      let startedAt = 0
      let stopped = false
      const enqueueAudio = (wav) => {
        if (stopped) return
        try {
          if (voiceSocketRef.current?.readyState === WebSocket.OPEN) {
            voicePendingRef.current = true
            setWorking(true)
            voiceSocketRef.current.send(wav)
          } else setError('Local speech service is reconnecting. Please try speaking again.')
        } catch (conversionError) { setError(`Audio could not be sent: ${conversionError.message}`) }
      }
      const finishUtterance = (shouldSend) => {
        if (!isRecording) return
        isRecording = false
        const longEnough = capturedFrames / context.sampleRate >= 0.35 && voicedFrames / context.sampleRate >= 0.15
        if (shouldSend && longEnough) {
          const ratio = 16000 / context.sampleRate
          const outputLength = Math.max(1, Math.floor(capturedFrames * ratio))
          const converted = new Float32Array(outputLength)
          let written = 0
          for (let inputIndex = 0; inputIndex < captured.length; inputIndex += 1) {
            const chunk = captured[inputIndex]
            const firstOutput = Math.floor(written * ratio)
            const nextWritten = written + chunk.length
            const endOutput = Math.min(outputLength, Math.floor(nextWritten * ratio))
            for (let outputIndex = firstOutput; outputIndex < endOutput; outputIndex += 1) {
              const sourceIndex = Math.min(chunk.length - 1, Math.floor((outputIndex / ratio) - written))
              converted[outputIndex] = chunk[sourceIndex] || 0
            }
            written = nextWritten
          }
          enqueueAudio(pcmToWav(converted, 16000))
        }
        captured = []
        capturedFrames = 0
        voicedFrames = 0
        if (!stopped && wakeRef.current) {
          setListenerState('listening')
          desktop?.setListenerStatus('Listening locally for Lilith')
        }
      }
      processor.onaudioprocess = (event) => {
        if (stopped) return
        const chunk = new Float32Array(event.inputBuffer.getChannelData(0))
        if (!isRecording) {
          preRoll.push(chunk)
          if (preRoll.length > 4) preRoll.shift()
          return
        }
        captured.push(chunk)
        capturedFrames += chunk.length
        let chunkEnergy = 0
        for (const sample of chunk) chunkEnergy += sample * sample
        if (Math.sqrt(chunkEnergy / chunk.length) > 0.008) voicedFrames += chunk.length
        if (Date.now() - startedAt >= 59000) finishUtterance(true)
      }
      const interval = window.setInterval(() => {
        if (stopped) return
        analyser.getFloatTimeDomainData(samples)
        let energy = 0
        for (const sample of samples) energy += sample * sample
        const rms = Math.sqrt(energy / samples.length)
        const now = Date.now()
        // Do not send Lilith's own spoken reply back into speech recognition.
        // Resume after a short tail delay for room/speaker echo to settle.
        const canHear = !speechRef.current && Date.now() >= playbackEndedAtRef.current
        if (!isRecording && canHear && rms > 0.012) {
          if (!candidateSince) candidateSince = now
          if (now - candidateSince >= 120) {
            captured = preRoll.slice()
            capturedFrames = captured.reduce((total, chunk) => total + chunk.length, 0)
            voicedFrames = 0
            silenceSince = 0
            startedAt = now
            isRecording = true
            setListenerState('capturing')
            desktop?.setListenerStatus('Hearing speech locally')
            candidateSince = 0
          }
        } else if (isRecording) {
          if (rms <= 0.009) {
            if (!silenceSince) silenceSince = now
            const silenceLimit = conversationRef.current ? 2400 : 1400
            if (now - silenceSince >= silenceLimit) finishUtterance(true)
          } else silenceSince = 0
        } else candidateSince = 0
      }, 50)
      listenerRef.current = { stop: () => {
        stopped = true
        window.clearInterval(interval)
        isRecording = false
        processor.onaudioprocess = null
        stream.getTracks().forEach((track) => track.stop())
        source.disconnect()
        analyser.disconnect()
        processor.disconnect()
        silentOutput.disconnect()
        void context.close()
      } }
      setListenerState('listening')
      desktop?.setListenerStatus('Listening locally for Lilith')
    } catch (micError) {
      setListenerState('off')
      setError(`Microphone unavailable: ${micError.message}`)
      wakeRef.current = false
      setWakeEnabled(false)
      await desktop?.updateSettings({ wakeEnabled: false })
    } finally { startingRef.current = false }
  }, [])

  useEffect(() => {
    if (wakeEnabled) void startListener()
    else stopListener()
    return () => stopListener()
  }, [wakeEnabled, startListener, stopListener])

  useEffect(() => {
    if (voiceReady && wakeEnabled) setError('')
  }, [voiceReady, wakeEnabled])

  const toggleWake = async () => {
    const next = !wakeEnabled
    wakeRef.current = next
    setWakeEnabled(next)
    await desktop?.updateSettings({ wakeEnabled: next })
  }

  const toggleConversation = () => {
    if (!wakeEnabled) return
    const voice = voiceSocketRef.current
    if (voice?.readyState !== WebSocket.OPEN) {
      setError('Local speech service is still connecting. Try again in a moment.')
      return
    }
    setError('')
    const next = !conversationRef.current
    setConversation(next)
    voice.send(JSON.stringify({ type: next ? 'start_conversation' : 'end_conversation' }))
  }

  const toggleMuted = () => {
    if (!muted) stopSpeaking()
    setMuted((value) => !value)
  }

  const minimizeLilith = () => {
    if (typeof desktop?.minimizeWindow !== 'function') {
      setError('The desktop controls are not loaded yet. Restart Lilith with Start Lilith.bat.')
      return
    }
    Promise.resolve(desktop.minimizeWindow()).catch((controlError) => setError(controlError.message || 'Could not minimize Lilith.'))
  }

  const closeLilith = () => {
    if (typeof desktop?.quit !== 'function') {
      setError('The desktop controls are not loaded yet. Restart Lilith with Start Lilith.bat.')
      return
    }
    Promise.resolve(desktop.quit()).catch((controlError) => setError(controlError.message || 'Could not close Lilith.'))
  }

  const toggleStartup = async () => {
    const next = !startWithWindows
    setStartWithWindows(next)
    await desktop?.updateSettings({ startWithWindows: next })
  }

  const addFiles = (event) => {
    const picked = [...(event.target.files || [])]
    event.target.value = ''
    if (!picked.length) return
    if (attachments.length + picked.length > 5) {
      setError('Attach up to five files at a time.')
      return
    }
    const maxBytes = 15 * 1024 * 1024
    const maxImageBytes = 8 * 1024 * 1024
    const isImage = (file) => /\.(jpe?g|png|webp)$/i.test(file.name)
    if (picked.some((file) => file.size > maxBytes || (isImage(file) && file.size > maxImageBytes))) {
      setError('Each file must be under 15 MB, and each image under 8 MB.')
      return
    }
    if ([...attachments, ...picked].reduce((sum, item) => sum + (item.file?.size || item.size), 0) > 25 * 1024 * 1024) {
      setError('Combined attachment size cannot exceed 25 MB.')
      return
    }
    setError('')
    setAttachments((current) => [...current, ...picked.map((file) => ({ file, preview: isImage(file) ? URL.createObjectURL(file) : '' }))])
  }

  const sendText = (event) => {
    event.preventDefault()
    const message = draft.trim()
    if ((!message && !attachments.length) || busyRef.current) return
    if (attachments.length) {
      setMessages((current) => [...current, {
        role: 'user', content: message || 'Please examine the attached file(s).', created_at: new Date().toISOString(),
        attachments: attachments.map(({ file, preview }) => ({ name: file.name, kind: /\.(jpe?g|png|webp)$/i.test(file.name) ? 'image' : 'document', preview })),
      }])
      setDraft(''); setError(''); setWorking(true)
      const form = new FormData()
      form.append('message', message)
      attachments.forEach(({ file }) => form.append('files', file))
      const attached = attachments
      setAttachments([])
      if (fileInputRef.current) fileInputRef.current.value = ''
      fetch('http://127.0.0.1:8000/chat-upload', { method: 'POST', body: form })
        .then(async (response) => {
          const payload = await response.json()
          if (!response.ok) throw new Error(payload.detail || 'Could not read the uploaded files.')
          setMessages((current) => [...current, { role: 'assistant', content: payload.response, created_at: new Date().toISOString() }])
          speak(payload.response)
        })
        .catch((requestError) => setError(requestError.message))
        .finally(() => {
          attached.forEach(({ preview }) => { if (preview) URL.revokeObjectURL(preview) })
          setWorking(false)
        })
      return
    }
    if (socketRef.current?.readyState !== WebSocket.OPEN) {
      setError('Lilith is still connecting to the local chat service. Keep your message in the box and try Send again in a moment.')
      return
    }
    setMessages((current) => [...current, { role: 'user', content: message, created_at: new Date().toISOString() }])
    setDraft(''); setError(''); setWorking(true)
    socketRef.current.send(message)
  }

  return <main className="app-shell">
    <header className="topbar">
      <div className="brand"><img src="/src/assets/hero.png" alt=""/><div><strong>Lilith</strong><span>PERSONAL · LOCAL · PRIVATE</span></div></div>
    </header>
    <section className="conversation" aria-live="polite">
      {messages.length === 0 ? <div className="welcome"><div className="orb"><img src="/src/assets/hero.png" alt=""/></div><p className="eyebrow">YOUR LOCAL COMPANION</p><h1>Here with you.</h1><p>Turn the mic on, say “Wake up” to begin, then speak freely until you say “stop talking”. You can also attach a document or image for Lilith to read locally.</p><button className={`wake-card ${wakeEnabled ? 'active' : ''}`} onClick={toggleWake}><span className="wake-icon"><Icon name="mic"/></span><span><b>{wakeEnabled ? 'Microphone is on' : 'Turn on microphone'}</b><small>{wakeEnabled ? 'Say “Wake up” to start an open conversation' : 'Lilith will listen only while this is on'}</small></span><span className={`switch ${wakeEnabled ? 'on' : ''}`} /></button><label className="startup-option"><input type="checkbox" checked={startWithWindows} onChange={toggleStartup}/> Start Lilith when I sign in to Windows</label><p className="online-note">Lilith checks the web when current or verified information would help. Ask “What sources did you use?” to see source links.</p></div> : <div className="message-list">{messages.map((message, index) => <article className={`message ${message.role}`} key={`${index}-${message.content.slice(0, 16)}`}><span className="message-label">{message.role === 'assistant' ? 'LILITH' : 'YOU'}</span><p>{message.content}</p>{message.attachments?.length > 0 && <div className="message-attachments">{message.attachments.map((attachment, i) => <div className="message-attachment" key={`${attachment.name}-${i}`}>{attachment.kind === 'image' && attachment.preview ? <img src={attachment.preview} alt={attachment.name}/> : <span className="file-glyph">{attachment.kind === 'image' ? '◉' : '▤'}</span>}<span>{attachment.name}</span></div>)}</div>}{message.sources?.length > 0 && <div className="source-list"><span>WEB SOURCES</span>{message.sources.map((source, sourceIndex) => <button key={`${source.url}-${sourceIndex}`} onClick={() => desktop?.openExternal(source.url) || window.open(source.url, '_blank', 'noopener,noreferrer')}>[{sourceIndex + 1}] {source.title}</button>)}</div>}{message.created_at && <time className="message-time" dateTime={message.created_at}>{formatMessageTime(message.created_at)}</time>}</article>)}{busy && <div className="thinking"><span/><span/><span/> Lilith is listening…</div>}</div>}
    </section>
    {error && <div className="error-banner"><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss">×</button></div>}
    <footer className="composer-area">
      <label className="startup-option persistent-startup"><input type="checkbox" checked={startWithWindows} onChange={toggleStartup}/> Start Lilith when I sign in to Windows</label>
      {attachments.length > 0 && <div className="attachment-preview">{attachments.map(({ file, preview }, index) => <div className="attachment-chip" key={`${file.name}-${index}`}>{preview && <img src={preview} alt=""/>}<span>{file.name}</span><button type="button" onClick={() => { if (preview) URL.revokeObjectURL(preview); setAttachments((current) => current.filter((_, itemIndex) => itemIndex !== index)) }} aria-label={`Remove ${file.name}`}>×</button></div>)}</div>}
      <form className="composer" onSubmit={sendText}><button className="attach-button" type="button" onClick={() => fileInputRef.current?.click()} title="Attach documents or images" aria-label="Attach files"><Icon name="attach"/></button><input ref={fileInputRef} className="file-input" type="file" multiple accept=".pdf,.docx,.xlsx,.csv,.txt,.md,.json,.jpg,.jpeg,.png,.webp" onChange={addFiles} aria-label="Choose files to attach"/><textarea ref={draftInputRef} rows={1} value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit() } }} placeholder={'Message Lilith · attach a file or image'} aria-label="Message Lilith"/><button disabled={(!draft.trim() && !attachments.length) || busy} aria-label="Send message"><Icon name="send"/></button></form>
      <div className="control-toolbar" aria-label="Assistant controls">
        <button className={`status-pill wake-control ${listenerState === 'listening' || listenerState === 'capturing' ? 'is-live' : ''}`} onClick={toggleWake} title="Toggle microphone listening"><i />{listenerState === 'capturing' ? 'HEARING SPEECH' : conversationActive ? 'CONVERSATION ON · SAY “STOP TALKING”' : listenerState === 'listening' ? 'MIC ON · SAY “WAKE UP” TO START' : listenerState === 'starting' ? 'STARTING MICROPHONE' : 'MIC OFF · CLICK TO TURN ON'}</button>
        <button className="session-button" disabled={!wakeEnabled} onClick={toggleConversation}>{conversationActive ? 'End conversation' : 'Start conversation'}</button>
        <button className={`stop-speaking ${speaking ? 'active' : ''}`} onClick={stopSpeaking} disabled={!speaking} aria-label="Stop Lilith speaking">STOP SPEAKING</button>
        <button className="icon-button" title={muted ? 'Enable spoken replies' : 'Mute spoken replies'} onClick={toggleMuted}>{muted ? 'VOICE OFF' : 'VOICE ON'}</button>
        <button className="window-control" title="Minimize Lilith to the taskbar" aria-label="Minimize Lilith" onClick={minimizeLilith}><Icon name="minimize"/><span>MINIMIZE</span></button>
        <button className="window-control close-control" title="Exit Lilith completely" aria-label="Close Lilith" onClick={closeLilith}><Icon name="close"/><span>CLOSE</span></button>
      </div>
      <p className="privacy-note">{!wakeEnabled ? 'Microphone is off' : conversationActive ? 'Open conversation · say “stop talking” to go quiet · speech stays local' : 'Mic on · say “Wake up” to start · speech stays local'} · Lilith checks the web when current or verified information would help; she shows sources when you ask. Attachments are processed locally and discarded after the reply.</p>
    </footer>
  </main>
}
