import { useCallback, useEffect, useRef, useState } from 'react'
import { useStore } from './store'
import { useKeys } from './useKeys'
import { parseEpub } from './epub/parse'
import { Miller } from './components/Miller'
import { Mindmap } from './components/Mindmap'
import { Keys, Settings } from './components/Settings'
import * as db from './db'

function Toolbar() {
  const book = useStore((s) => s.book)!
  const settings = useStore((s) => s.settings)
  const pregen = useStore((s) => s.pregen)
  const update = useStore((s) => s.updateSettings)
  const setOpen = useStore((s) => s.setSettingsOpen)
  const closeBook = useStore((s) => s.closeBook)
  const resetPositions = useStore((s) => s.resetPositions)
  const pregenChapters = useStore((s) => s.pregenChapters)
  const expandAllTo = useStore((s) => s.expandAllTo)

  return (
    <div className="toolbar">
      <span className="brand">BookJelly</span>
      <span className="title" title={book.meta.title}>
        {book.meta.title}
      </span>
      {book.meta.creator ? <span className="pill">{book.meta.creator}</span> : null}

      <span className="spacer" />

      <div className="seg">
        <button data-on={settings.view === 'miller'} onClick={() => update({ view: 'miller' })}>
          Columns
        </button>
        <button data-on={settings.view === 'mindmap'} onClick={() => update({ view: 'mindmap' })}>
          Mindmap
        </button>
      </div>

      {settings.view === 'mindmap' ? (
        <button onClick={resetPositions} title="Snap every card back to auto-layout">
          Reset layout
        </button>
      ) : null}

      <button onClick={() => expandAllTo(3)} title="Open every chapter">
        Expand chapters
      </button>
      <button onClick={() => void pregenChapters()} disabled={pregen.running}>
        {pregen.running ? `Summarizing ${pregen.done}/${pregen.total}…` : 'Pre-gen chapters'}
      </button>
      <button
        onClick={() => update({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}
        title="Toggle theme"
      >
        {settings.theme === 'dark' ? '☾' : '☀'}
      </button>
      <button onClick={() => setOpen(true)}>Settings</button>
      <button onClick={closeBook}>Close</button>
    </div>
  )
}

function Landing({ onFile }: { onFile: (f: File) => void }) {
  const [recent, setRecent] = useState<{ id: string; title: string; addedAt: number }[]>([])
  const input = useRef<HTMLInputElement>(null)
  const setOpen = useStore((s) => s.setSettingsOpen)

  useEffect(() => {
    void db.listBooks().then(setRecent)
  }, [])

  return (
    <div
      className="drop"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        const f = e.dataTransfer.files[0]
        if (f) onFile(f)
      }}
    >
      <div className="inner">
        <h1>
          <span className="brand">BookJelly</span>
        </h1>
        <p>Drop an .epub here, or</p>
        <p>
          <button onClick={() => input.current?.click()}>Choose file…</button>{' '}
          <button onClick={() => setOpen(true)}>Settings</button>
        </p>
        <input
          ref={input}
          type="file"
          accept=".epub"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) onFile(f)
          }}
        />

        {recent.length ? (
          <div className="recent">
            <div className="column-head">Previously opened — re-drop the file to reopen</div>
            {recent.map((r) => (
              <div className="row" key={r.id}>
                <span>{r.title}</span>
                <button
                  onClick={() =>
                    void db.deleteBook(r.id).then(() => db.listBooks().then(setRecent))
                  }
                  title="Forget this book and its cached summaries"
                >
                  Forget
                </button>
              </div>
            ))}
          </div>
        ) : null}

        <div className="keys">
          <Keys />
        </div>
      </div>
    </div>
  )
}

export default function App() {
  const book = useStore((s) => s.book)
  const loading = useStore((s) => s.loading)
  const error = useStore((s) => s.error)
  const settings = useStore((s) => s.settings)
  const openBook = useStore((s) => s.openBook)
  const setLoading = useStore((s) => s.setLoading)
  const setError = useStore((s) => s.setError)

  useKeys()

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme
  }, [settings.theme])

  const onFile = useCallback(
    async (f: File) => {
      setLoading(`Parsing ${f.name}…`)
      try {
        const parsed = await parseEpub(f)
        await openBook(parsed)
      } catch (e) {
        setError(`Could not read that epub — ${(e as Error).message}`)
      } finally {
        setLoading(null)
      }
    },
    [openBook, setLoading, setError],
  )

  return (
    <div className="app">
      {book ? <Toolbar /> : null}
      {loading ? <div className="banner">{loading}</div> : null}
      {error ? (
        <div className="banner err">
          <span style={{ flex: 1 }}>{error}</span>
          <button onClick={() => setError(null)}>Dismiss</button>
        </div>
      ) : null}

      {book ? (
        <div className="canvas">{settings.view === 'miller' ? <Miller /> : <Mindmap />}</div>
      ) : (
        <Landing onFile={onFile} />
      )}

      <Settings />
    </div>
  )
}
