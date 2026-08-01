import { useStore } from '../store'
import { PROVIDERS } from '../llm/providers'
import type { ProviderId } from '../types'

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
          <label>Font size</label>
          <input
            type="number"
            min={10}
            max={24}
            step={1}
            value={settings.fontSize ?? 14}
            onChange={(e) => update({ fontSize: Math.max(10, Math.min(24, Number(e.target.value))) })}
            style={{ width: 70 }}
          />
          <span style={{ color: 'var(--dim)', fontSize: 12 }}>px (10-24)</span>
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
  ['Alt+Up / Down', 'Previous / next card at this level, best available'],
  ['Ctrl+Shift+Up / Down', 'Force open and go to the next card at this exact level'],
  ['Alt+Right / Left', 'Into first child (force-open) / out to parent'],
  ['Ctrl+Shift+Right', 'Open one level to the right and go in'],
  ['Ctrl+Shift+Left', 'Collapse this card and go to parent'],
  ['Enter', 'Open / close this card'],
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
