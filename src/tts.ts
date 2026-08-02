import type { TtsConfig } from './types'

let currentAudio: HTMLAudioElement | null = null

export function stopSpeaking() {
  if (currentAudio) {
    currentAudio.pause()
    currentAudio.src = ''
    currentAudio = null
  }
  window.speechSynthesis?.cancel()
}

export function isSpeaking(): boolean {
  return !!(currentAudio && !currentAudio.paused) || (window.speechSynthesis?.speaking ?? false)
}

async function playBlob(blob: Blob): Promise<void> {
  const url = URL.createObjectURL(blob)
  const audio = new Audio(url)
  currentAudio = audio
  return new Promise((resolve) => {
    audio.onended = () => { URL.revokeObjectURL(url); currentAudio = null; resolve() }
    audio.onerror = () => { URL.revokeObjectURL(url); currentAudio = null; resolve() }
    audio.play().catch(resolve)
  })
}

async function playBase64(b64: string): Promise<void> {
  const bytes = atob(b64)
  const arr = new Uint8Array(bytes.length)
  for (let i = 0; i < bytes.length; i++) arr[i] = bytes.charCodeAt(i)
  return playBlob(new Blob([arr], { type: 'audio/mpeg' }))
}

function xmlEsc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export async function speak(text: string, tts: TtsConfig): Promise<void> {
  stopSpeaking()
  if (!text.trim()) return
  const rate = tts.rate ?? 1

  if (!tts.provider || tts.provider === 'browser') {
    // Resolve only when the utterance actually finishes, so callers can keep a
    // "speaking" indicator lit for the duration.
    return new Promise<void>((resolve) => {
      const u = new SpeechSynthesisUtterance(text)
      u.rate = rate
      // Chrome silently stops long utterances after ~15s unless nudged.
      const keepAlive = window.setInterval(() => {
        if (!window.speechSynthesis.speaking) {
          window.clearInterval(keepAlive)
          return
        }
        window.speechSynthesis.pause()
        window.speechSynthesis.resume()
      }, 10000)
      const done = () => {
        window.clearInterval(keepAlive)
        resolve()
      }
      u.onend = done
      u.onerror = done
      window.speechSynthesis.speak(u)
    })
  }

  if (tts.provider === 'openai') {
    const model = tts.openaiModel || 'tts-1'
    const res = await fetch('https://api.openai.com/v1/audio/speech', {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${tts.openaiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        input: text.slice(0, 4096),
        voice: tts.openaiVoice || 'nova',
        speed: Math.max(0.25, Math.min(4, rate)),
      }),
    })
    if (!res.ok) throw new Error(`OpenAI TTS ${res.status}: ${await res.text()}`)
    await playBlob(await res.blob())
    return
  }

  if (tts.provider === 'azure') {
    const region = tts.azureRegion || 'eastus'
    const voice = tts.azureVoice || 'en-US-JennyNeural'
    const ssml =
      `<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='en-US'>` +
      `<voice name='${xmlEsc(voice)}'><prosody rate='${rate}'>${xmlEsc(text)}</prosody></voice></speak>`
    const res = await fetch(
      `https://${region}.tts.speech.microsoft.com/cognitiveservices/v1`,
      {
        method: 'POST',
        headers: {
          'Ocp-Apim-Subscription-Key': tts.azureKey,
          'Content-Type': 'application/ssml+xml',
          'X-Microsoft-OutputFormat': 'audio-24khz-96kbitrate-mono-mp3',
        },
        body: ssml,
      },
    )
    if (!res.ok) throw new Error(`Azure TTS ${res.status}: ${await res.text()}`)
    await playBlob(await res.blob())
    return
  }

  if (tts.provider === 'gemini') {
    if ((tts.geminiApi ?? 'cloud') === 'native') {
      // Gemini 2.5 Flash native TTS via Gemini API
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash-preview-tts:generateContent?key=${tts.geminiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: text.slice(0, 5000) }] }],
            generationConfig: {
              responseModalities: ['AUDIO'],
              speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: tts.geminiVoice || 'Kore' } } },
            },
          }),
        },
      )
      if (!res.ok) throw new Error(`Gemini TTS ${res.status}: ${await res.text()}`)
      const data = await res.json()
      const b64 = data.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data
      if (b64) await playBase64(b64)
    } else {
      // Google Cloud Text-to-Speech (Wavenet / Neural2 / Studio voices)
      const res = await fetch(
        `https://texttospeech.googleapis.com/v1/text:synthesize?key=${tts.geminiKey}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            input: { text: text.slice(0, 5000) },
            voice: { languageCode: 'en-US', name: tts.geminiVoice || 'en-US-Wavenet-D' },
            audioConfig: { audioEncoding: 'MP3', speakingRate: rate },
          }),
        },
      )
      if (!res.ok) throw new Error(`Google Cloud TTS ${res.status}: ${await res.text()}`)
      const { audioContent } = (await res.json()) as { audioContent: string }
      await playBase64(audioContent)
    }
    return
  }
}
