import { useStore } from '../store'

export function Sidebar() {
  const book = useStore((s) => s.book)
  const open = useStore((s) => s.sidebarOpen)
  const tab = useStore((s) => s.sidebarTab)
  const setSidebar = useStore((s) => s.setSidebar)
  const highlights = useStore((s) => s.highlights)
  const variants = useStore((s) => s.variants)
  const ui = useStore((s) => s.ui)
  const setFocus = useStore((s) => s.setFocus)
  const removeHighlight = useStore((s) => s.removeHighlight)

  if (!open || !book) return null

  const allHighlights = Object.entries(highlights).flatMap(([nodeId, hs]) =>
    hs.map((h) => ({ ...h, nodeId })),
  ).sort((a, b) => b.createdAt - a.createdAt)

  const allNotes = Object.entries(variants).flatMap(([nodeId, vs]) => {
    const note = vs.find((v) => v.kind === 'note')
    return note && note.text ? [{ nodeId, text: note.text }] : []
  })

  const allFavs = Object.entries(ui)
    .filter(([, v]) => v.favorite)
    .map(([nodeId]) => nodeId)

  const nodeLabel = (nodeId: string) => {
    const n = book.nodes[nodeId]
    return n ? n.title : nodeId
  }

  const go = (nodeId: string) => {
    setFocus(nodeId)
    setSidebar(false)
  }

  return (
    <div className="sidebar">
      <div className="sidebar-head">
        <div className="sidebar-tabs">
          {(['highlights', 'notes', 'favorites'] as const).map((t) => (
            <button key={t} data-on={tab === t} onClick={() => setSidebar(true, t)}>
              {t === 'highlights' ? `◆ Highlights (${allHighlights.length})` : t === 'notes' ? `✎ Notes (${allNotes.length})` : `★ Favorites (${allFavs.length})`}
            </button>
          ))}
        </div>
        <button className="sidebar-close" onClick={() => setSidebar(false)}>✕</button>
      </div>

      <div className="sidebar-body">
        {tab === 'highlights' && (
          allHighlights.length === 0
            ? <div className="sidebar-empty">No highlights yet. Select text in any card to highlight it.</div>
            : allHighlights.map((h) => (
              <div key={h.id} className="sidebar-item">
                <div className="sidebar-item-text">"{h.text}"</div>
                <div className="sidebar-item-meta">
                  <button className="sidebar-link" onClick={() => go(h.nodeId)}>{nodeLabel(h.nodeId)}</button>
                  <button className="sidebar-del" onClick={() => removeHighlight(h.nodeId, h.id)}>✕</button>
                </div>
              </div>
            ))
        )}

        {tab === 'notes' && (
          allNotes.length === 0
            ? <div className="sidebar-empty">No notes yet. Use Note in the context menu.</div>
            : allNotes.map((n) => (
              <div key={n.nodeId} className="sidebar-item">
                <div className="sidebar-item-text">{n.text}</div>
                <div className="sidebar-item-meta">
                  <button className="sidebar-link" onClick={() => go(n.nodeId)}>{nodeLabel(n.nodeId)}</button>
                </div>
              </div>
            ))
        )}

        {tab === 'favorites' && (
          allFavs.length === 0
            ? <div className="sidebar-empty">No favorites yet. Press f or use the context menu.</div>
            : allFavs.map((nodeId) => (
              <div key={nodeId} className="sidebar-item">
                <button className="sidebar-link" onClick={() => go(nodeId)}>★ {nodeLabel(nodeId)}</button>
              </div>
            ))
        )}
      </div>
    </div>
  )
}
