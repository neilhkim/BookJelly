import type { ProviderConfig, ProviderId } from '../types'

export interface ProviderInfo {
  label: string
  defaultModel: string
  models: string[]
  keyHint: string
}

export const PROVIDERS: Record<ProviderId, ProviderInfo> = {
  anthropic: {
    label: 'Anthropic',
    defaultModel: 'claude-sonnet-4-5',
    models: [
      'claude-opus-4-5',
      'claude-sonnet-4-5',
      'claude-haiku-4-5',
      'claude-3-5-sonnet-20241022',
      'claude-3-5-haiku-20241022',
      'claude-3-opus-20240229',
    ],
    keyHint: 'sk-ant-…',
  },
  openai: {
    label: 'OpenAI',
    defaultModel: 'gpt-4.1-mini',
    models: [
      'gpt-4.1',
      'gpt-4.1-mini',
      'gpt-4.1-nano',
      'gpt-4o',
      'gpt-4o-mini',
      'o3',
      'o4-mini',
    ],
    keyHint: 'sk-…',
  },
  gemini: {
    label: 'Google Gemini',
    defaultModel: 'gemini-2.5-flash',
    models: [
      'gemini-2.5-pro',
      'gemini-2.5-flash',
      'gemini-2.0-flash',
      'gemini-2.0-flash-lite',
      'gemini-1.5-pro',
      'gemini-1.5-flash',
    ],
    keyHint: 'AIza…',
  },
  deepseek: {
    label: 'DeepSeek',
    defaultModel: 'deepseek-chat',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    keyHint: 'sk-…',
  },
  custom: {
    label: 'Custom (OpenAI-compatible)',
    defaultModel: '',
    models: [],
    keyHint: 'any key your endpoint expects',
  },
}

export interface StreamArgs {
  system: string
  user: string
  maxTokens?: number
  signal?: AbortSignal
  onDelta: (chunk: string) => void
}

/** Read an SSE body and hand each `data:` payload to `onEvent`. */
async function readSSE(res: Response, onEvent: (json: any) => void) {
  const reader = res.body!.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    const lines = buf.split('\n')
    buf = lines.pop() ?? ''
    for (const line of lines) {
      if (!line.startsWith('data:')) continue
      const payload = line.slice(5).trim()
      if (!payload || payload === '[DONE]') continue
      try {
        onEvent(JSON.parse(payload))
      } catch {
        /* keepalive or partial frame */
      }
    }
  }
}

async function failure(res: Response): Promise<never> {
  const body = await res.text().catch(() => '')
  let detail = body.slice(0, 400)
  try {
    const j = JSON.parse(body)
    detail = j.error?.message ?? j.message ?? detail
  } catch {
    /* not JSON */
  }
  throw new Error(`${res.status} ${res.statusText}${detail ? ` — ${detail}` : ''}`)
}

function openaiCompatibleUrl(cfg: ProviderConfig): string {
  if (cfg.id === 'openai') return 'https://api.openai.com/v1/chat/completions'
  if (cfg.id === 'deepseek') return 'https://api.deepseek.com/chat/completions'
  const base = (cfg.baseUrl ?? '').replace(/\/+$/, '')
  return `${base}/chat/completions`
}

export async function streamCompletion(cfg: ProviderConfig, args: StreamArgs): Promise<string> {
  if (!cfg.apiKey) throw new Error('No API key set for this provider. Open Settings (⌘/Ctrl+,).')
  const max = args.maxTokens ?? 1400
  let full = ''
  const emit = (t: string) => {
    if (!t) return
    full += t
    args.onDelta(t)
  }

  if (cfg.id === 'anthropic') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      signal: args.signal,
      headers: {
        'content-type': 'application/json',
        'x-api-key': cfg.apiKey,
        'anthropic-version': '2023-06-01',
        // Required for calls made directly from a browser page.
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: cfg.model,
        max_tokens: max,
        system: args.system,
        stream: true,
        messages: [{ role: 'user', content: args.user }],
      }),
    })
    if (!res.ok) await failure(res)
    await readSSE(res, (e) => {
      if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta') emit(e.delta.text)
    })
    return full
  }

  if (cfg.id === 'gemini') {
    const url =
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}` +
      `:streamGenerateContent?alt=sse&key=${encodeURIComponent(cfg.apiKey)}`
    const res = await fetch(url, {
      method: 'POST',
      signal: args.signal,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: args.system }] },
        contents: [{ role: 'user', parts: [{ text: args.user }] }],
        generationConfig: { maxOutputTokens: max },
      }),
    })
    if (!res.ok) await failure(res)
    await readSSE(res, (e) => {
      for (const part of e.candidates?.[0]?.content?.parts ?? []) emit(part.text ?? '')
    })
    return full
  }

  // openai, deepseek, and any custom OpenAI-compatible endpoint
  const res = await fetch(openaiCompatibleUrl(cfg), {
    method: 'POST',
    signal: args.signal,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.apiKey}` },
    body: JSON.stringify({
      model: cfg.model,
      max_tokens: max,
      stream: true,
      messages: [
        { role: 'system', content: args.system },
        { role: 'user', content: args.user },
      ],
    }),
  })
  if (!res.ok) await failure(res)
  await readSSE(res, (e) => emit(e.choices?.[0]?.delta?.content ?? ''))
  return full
}
