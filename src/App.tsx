import { useCallback, useEffect } from 'react'
import { useStore } from './store'
import { useKeys } from './useKeys'
import { parseEpub } from './epub/parse'
import { downloadHtml } from './epub/export'
import { Miller } from './components/Miller'
import { Keys, Settings } from './components/Settings'
import { Sidebar } from './components/Sidebar'
import * as db from './db'
import { useState, useRef } from 'react'

function Toolbar() {
  const book = useStore((s) => s.book)!
  const settings = useStore((s) => s.settings)
  const pregen = useStore((s) => s.pregen)
  const setSidebar = useStore((s) => s.setSidebar)
  const setOpen = useStore((s) => s.setSettingsOpen)
  const closeBook = useStore((s) => s.closeBook)
  const expandAllTo = useStore((s) => s.expandAllTo)
  const pregenChapters = useStore((s) => s.pregenChapters)
  const pregenAll = useStore((s) => s.pregenAll)

  return (
    <div className="toolbar">
      <span className="brand">BookJelly</span>
      <span className="title" title={book.meta.title}>
        {book.meta.title}
      </span>
      {book.meta.creator ? <span className="pill">{book.meta.creator}</span> : null}
      <span className="spacer" />
      <button onClick={() => expandAllTo(3)} title="Open every chapter">Chapters</button>
      <button onClick={() => void pregenChapters()} disabled={pregen.running}>
        {pregen.running ? `Summarizing ${pregen.done}/${pregen.total}…` : 'Summarize all'}
      </button>
      <button onClick={() => setSidebar(true, 'highlights')} title="Highlights, notes, favorites">◆ Review</button>
      <button
        disabled={pregen.running}
        onClick={async () => {
          await pregenAll()
          downloadHtml(book, useStore.getState().variants, useStore.getState().highlights)
        }}
        title="Generate all missing summaries then download as HTML"
      >
        {pregen.running ? null : '↓ HTML'}
      </button>
      <button onClick={() => setOpen(true)}>Settings</button>
      <button
        onClick={() => useStore.getState().updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}
        title="Toggle theme"
      >
        {settings.theme === 'dark' ? '☾' : '☀'}
      </button>
      <button onClick={closeBook}>Close</button>
    </div>
  )
}

function Landing({ onFile, onReopen }: { onFile: (f: File) => void; onReopen: (id: string) => void }) {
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
            <div className="column-head">Previously opened</div>
            {recent.map((r) => (
              <div className="row" key={r.id}>
                <span style={{ flex: 1 }}>{r.title}</span>
                <button onClick={() => onReopen(r.id)} title="Reopen this book">
                  Open
                </button>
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
  const lastPosition = useStore((s) => s.lastPosition)
  const returnToLastPosition = useStore((s) => s.returnToLastPosition)
  const dismissLastPosition = useStore((s) => s.dismissLastPosition)

  useKeys()

  const onReopen = useCallback(
    async (id: string) => {
      setLoading('Reopening…')
      try {
        const stored = await db.loadBook(id)
        if (stored) await openBook(stored)
        else setError('Book data not found — please re-open the EPUB file.')
      } catch (e) {
        setError(`Could not reopen — ${(e as Error).message}`)
      } finally {
        setLoading(null)
      }
    },
    [openBook, setLoading, setError],
  )

  // Auto-load the most recently opened book on startup
  useEffect(() => {
    void db.listBooks().then(async (list) => {
      if (!list.length || useStore.getState().book) return
      const stored = await db.loadBook(list[0].id)
      if (stored && !useStore.getState().book) await openBook(stored)
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme
  }, [settings.theme])

  useEffect(() => {
    document.documentElement.style.setProperty('--font-size', `${settings.fontSize ?? 14}px`)
  }, [settings.fontSize])

  useEffect(() => {
    const close = () => useStore.getState().setContextMenu(null)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [])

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
      {book && lastPosition ? (
        <div className="banner pos-banner">
          <span>📍 You have a saved reading position in this book.</span>
          <button onClick={returnToLastPosition}>Return to it</button>
          <button onClick={dismissLastPosition} style={{ marginLeft: 'auto', opacity: 0.6 }}>✕</button>
        </div>
      ) : null}

      <div className="app-body">
        {book ? (
          <div className="canvas">
            <Miller />
          </div>
        ) : (
          <Landing onFile={onFile} onReopen={onReopen} />
        )}
        <Sidebar />
      </div>

      <Settings />
    </div>
  )
}
