import { useStore } from '../store'
import { PROVIDERS } from '../llm/providers'
import type { ProviderId, TtsProvider } from '../types'

export function Settings() {
  const open = useStore((s) => s.settingsOpen)
  const settings = useStore((s) => s.settings)
  const setOpen = useStore((s) => s.setSettingsOpen)
  const update = useStore((s) => s.updateSettings)
  const updateProvider = useStore((s) => s.updateProvider)

  if (!open) return null
  const pid = settings.provider
  const p = settings.providers[pid]
  const info = PROVIDERS[pid]

  return (
    <div className="modal-bg" onClick={() => setOpen(false)}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <h2>Settings</h2>

        <div className="row">
          <label>Provider</label>
          <select value={pid} onChange={(e) => update({ provider: e.target.value as ProviderId })}>
            {(Object.keys(PROVIDERS) as ProviderId[]).map((id) => (
              <option key={id} value={id}>
                {PROVIDERS[id].label}
              </option>
            ))}
          </select>
        </div>

        <div className="row">
          <label>API key</label>
          <input
            type="password"
            value={p.apiKey}
            placeholder={info.keyHint}
            onChange={(e) => updateProvider(pid, { apiKey: e.target.value })}
          />
        </div>

        <div className="row">
          <label>Model</label>
          <input
            value={p.model}
            list={`models-${pid}`}
            placeholder={info.defaultModel}
            onChange={(e) => updateProvider(pid, { model: e.target.value })}
          />
          <datalist id={`models-${pid}`}>
            {info.models.map((m) => (
              <option key={m} value={m} />
            ))}
          </datalist>
        </div>

        {pid === 'custom' ? (
          <div className="row">
            <label>Base URL</label>
            <input
              value={p.baseUrl ?? ''}
              placeholder="https://host/v1"
              onChange={(e) => updateProvider(pid, { baseUrl: e.target.value })}
            />
          </div>
        ) : null}

        <div className="row">
          <label>Translate to</label>
          <input
            value={settings.translateTo}
            onChange={(e) => update({ translateTo: e.target.value })}
          />
        </div>

        <div className="row">
          <label>Theme</label>
          <div className="seg">
            <button data-on={settings.theme === 'dark'} onClick={() => update({ theme: 'dark' })}>
              Dark
            </button>
            <button data-on={settings.theme === 'light'} onClick={() => update({ theme: 'light' })}>
              Light
            </button>
          </div>
        </div>

        <div className="row">
          <label>↑/↓ nav action</label>
          <div className="seg">
            <button data-on={settings.paraNavMode === 'focus'} onClick={() => update({ paraNavMode: 'focus' })}>
              Focus
            </button>
            <button data-on={settings.paraNavMode === 'tts'} onClick={() => update({ paraNavMode: 'tts' })}>
              TTS
            </button>
          </div>
        </div>

        <div className="row">
          <label>Font size</label>
          <input
            type="number"
            min={10}
            max={56}
            step={1}
            value={settings.fontSize ?? 14}
            onChange={(e) => update({ fontSize: Math.max(10, Math.min(56, Number(e.target.value))) })}
            style={{ width: 70 }}
          />
          <span style={{ color: 'var(--dim)', fontSize: 12 }}>px (10-56)</span>
        </div>

        <hr style={{ border: 'none', borderTop: '1px solid var(--line)', margin: '14px 0' }} />
        <h3 style={{ margin: '0 0 8px', fontSize: 14 }}>Text-to-Speech</h3>

        <div className="row">
          <label>TTS provider</label>
          <select
            value={settings.tts?.provider ?? 'browser'}
            onChange={(e) => update({ tts: { ...settings.tts, provider: e.target.value as TtsProvider } })}
          >
            <option value="browser">Browser (free, built-in)</option>
            <option value="openai">OpenAI TTS</option>
            <option value="azure">Azure Cognitive Services</option>
            <option value="gemini">Google TTS (Cloud / Gemini)</option>
          </select>
        </div>

        {settings.tts?.provider === 'openai' && (
          <>
            <div className="row">
              <label>OpenAI key</label>
              <input type="password" value={settings.tts.openaiKey} placeholder="sk-…"
                onChange={(e) => update({ tts: { ...settings.tts, openaiKey: e.target.value } })} />
            </div>
            <div className="row">
              <label>Model</label>
              <select value={settings.tts.openaiModel || 'tts-1'}
                onChange={(e) => update({ tts: { ...settings.tts, openaiModel: e.target.value } })}>
                <option value="tts-1">tts-1 (faster, lower quality)</option>
                <option value="tts-1-hd">tts-1-hd (higher quality)</option>
                <option value="gpt-4o-mini-tts">gpt-4o-mini-tts (latest, more voices)</option>
              </select>
            </div>
            <div className="row">
              <label>Voice</label>
              <select value={settings.tts.openaiVoice || 'nova'}
                onChange={(e) => update({ tts: { ...settings.tts, openaiVoice: e.target.value } })}>
                {(settings.tts.openaiModel === 'gpt-4o-mini-tts'
                  ? ['alloy','ash','ballad','coral','echo','fable','onyx','nova','sage','shimmer','verse']
                  : ['alloy','echo','fable','onyx','nova','shimmer']
                ).map(v => <option key={v} value={v}>{v}</option>)}
              </select>
            </div>
          </>
        )}

        {settings.tts?.provider === 'azure' && (
          <>
            <div className="row">
              <label>Azure key</label>
              <input type="password" value={settings.tts.azureKey} placeholder="Subscription key"
                onChange={(e) => update({ tts: { ...settings.tts, azureKey: e.target.value } })} />
            </div>
            <div className="row">
              <label>Region</label>
              <input value={settings.tts.azureRegion} placeholder="eastus"
                onChange={(e) => update({ tts: { ...settings.tts, azureRegion: e.target.value } })} />
            </div>
            <div className="row">
              <label>Voice name</label>
              <input value={settings.tts.azureVoice} placeholder="en-US-JennyNeural"
                list="azure-voices"
                onChange={(e) => update({ tts: { ...settings.tts, azureVoice: e.target.value } })} />
              <datalist id="azure-voices">
                {[
                  'en-US-JennyNeural','en-US-AriaNeural','en-US-GuyNeural','en-US-DavisNeural',
                  'en-US-NancyNeural','en-US-AmberNeural','en-US-AnaNeural','en-US-AndrewNeural',
                  'en-US-BrianNeural','en-US-EmmaNeural','en-GB-SoniaNeural','en-GB-RyanNeural',
                  'en-AU-NatashaNeural','en-AU-WilliamNeural','en-CA-ClaraNeural',
                ].map(v => <option key={v} value={v} />)}
              </datalist>
            </div>
          </>
        )}

        {settings.tts?.provider === 'gemini' && (
          <>
            <div className="row">
              <label>Google key</label>
              <input type="password" value={settings.tts.geminiKey} placeholder="AIza…"
                onChange={(e) => update({ tts: { ...settings.tts, geminiKey: e.target.value } })} />
            </div>
            <div className="row">
              <label>API</label>
              <select value={settings.tts.geminiApi ?? 'cloud'}
                onChange={(e) => update({ tts: { ...settings.tts, geminiApi: e.target.value as 'cloud' | 'native' } })}>
                <option value="cloud">Google Cloud TTS (Wavenet / Neural2 / Studio)</option>
                <option value="native">Gemini 2.5 Flash TTS (newer, natural voices)</option>
              </select>
            </div>
            <div className="row">
              <label>Voice</label>
              {(settings.tts.geminiApi ?? 'cloud') === 'native' ? (
                <select value={settings.tts.geminiVoice || 'Kore'}
                  onChange={(e) => update({ tts: { ...settings.tts, geminiVoice: e.target.value } })}>
                  {['Aoede','Charon','Fenrir','Kore','Puck','Schedar','Zephyr',
                    'Callirrhoe','Despina','Erinome','Gacrux','Laomedeia','Sulafat','Umbriel',
                  ].map(v => <option key={v} value={v}>{v}</option>)}
                </select>
              ) : (
                <input value={settings.tts.geminiVoice || ''} placeholder="en-US-Wavenet-D"
                  list="gcloud-voices"
                  onChange={(e) => update({ tts: { ...settings.tts, geminiVoice: e.target.value } })} />
              )}
              {(settings.tts.geminiApi ?? 'cloud') === 'cloud' && (
                <datalist id="gcloud-voices">
                  {[
                    'en-US-Wavenet-A','en-US-Wavenet-B','en-US-Wavenet-C','en-US-Wavenet-D',
                    'en-US-Neural2-A','en-US-Neural2-C','en-US-Neural2-D','en-US-Neural2-F',
                    'en-US-Studio-O','en-US-Studio-Q',
                    'en-GB-Wavenet-A','en-GB-Wavenet-B','en-GB-Neural2-A','en-GB-Neural2-B',
                  ].map(v => <option key={v} value={v} />)}
                </datalist>
              )}
            </div>
          </>
        )}

        <div className="row">
          <label>Speed</label>
          <input type="range" min={0.5} max={2} step={0.1}
            value={settings.tts?.rate ?? 1}
            onChange={(e) => update({ tts: { ...settings.tts, rate: Number(e.target.value) } })}
            style={{ flex: 1 }} />
          <span style={{ color: 'var(--dim)', fontSize: 12, minWidth: 32 }}>{settings.tts?.rate ?? 1}×</span>
        </div>

        <p className="note">
          The key is stored in this browser&apos;s localStorage in plain text and sent directly from
          this page to the provider. Fine for a local tool on a machine you control.
        </p>

        <div className="keys" style={{ marginTop: 14 }}>
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Keys</div>
          <Keys />
        </div>

        <div className="foot">
          <button onClick={() => setOpen(false)}>Done</button>
        </div>
      </div>
    </div>
  )
}

const KEYS: [string, string][] = [
  ['1 ... 9', 'Jump to that level (up always; down only if already open)'],
  ['0', 'Jump to raw content'],
  ['Ctrl+Shift+digit', 'Force the tree open and jump there'],
  ['↑ / ↓', 'Previous / next card at this level, best available'],
  ['→ / ←', 'Into first child (force-open) / out to parent'],
  ['Ctrl+Shift+↑ / ↓', 'Force open and go to the next card at this exact level'],
  ['Ctrl+Shift+→', 'Open one level to the right and go in'],
  ['Ctrl+Shift+←', 'Collapse this card and go to parent'],
  ['PgDn / PgUp', 'Scroll within the focused card'],
  ['Alt+PgDn / PgUp', 'Navigate to next / previous card'],
  ['Enter', 'Toggle read (on leaf) / open-close (on section)'],
  ['Space', 'Stop TTS'],
  ['c', 'Collapse everything below this card'],
  ['f', 'Favorite'],
  ['[ / ]', "Flip through this card's faces"],
  ['Ctrl+,', 'Settings'],
]

export function Keys() {
  return (
    <>
      {KEYS.map(([k, d]) => (
        <div key={k}>
          <kbd>{k}</kbd>
          <span>{d}</span>
        </div>
      ))}
    </>
  )
}
