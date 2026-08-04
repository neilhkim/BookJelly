import { useMemo, useEffect, useRef } from 'react'
import { useStore } from '../store'
import { ancestors } from '../nav'
import { Card } from './Card'
import { speak, stopSpeaking } from '../tts'

const LEVEL_NAMES = ['Raw content', 'Book', 'Chapter', 'Section', 'Subsection', 'Sub-subsection']

export function Miller() {
  const book = useStore((s) => s.book)!
  const expanded = useStore((s) => s.expanded)
  const focus = useStore((s) => s.focus)
  const pinned = useStore((s) => s.pinned)
  const settings = useStore((s) => s.settings)
  const setSpeaking = useStore((s) => s.setSpeaking)
  const setFocus = useStore((s) => s.setFocus)
  const setSidebar = useStore((s) => s.setSidebar)

  const { columns, chain } = useMemo(() => {
    const ch = focus
      ? [...ancestors(book, focus).reverse(), book.nodes[focus]]
      : [book.nodes[book.rootId]]
    const cols: { parentId: string; ids: string[] }[] = []
    cols.push({ parentId: '', ids: [book.rootId] })
    for (const node of ch) {
      if (!node.children.length || !expanded.has(node.id)) break
      cols.push({ parentId: node.id, ids: node.children })
    }
    return { columns: cols, chain: ch }
  }, [book, expanded, focus])

  // Leaf column state used by both the column renderer and the floating nav
  const leafNav = useMemo(() => {
    for (let ci = 0; ci < columns.length; ci++) {
      const col = columns[ci]
      if (!col.ids.length || book.nodes[col.ids[0]].kind !== 'leaf') continue
      const focusedId = chain[ci]?.id
      const focusIdx = focusedId ? col.ids.indexOf(focusedId) : -1
      if (focusIdx === -1) return null
      return { ids: col.ids, focusIdx, hasPrev: focusIdx > 0, hasNext: focusIdx < col.ids.length - 1 }
    }
    return null
  }, [columns, chain, book])

  const focusDepth = focus ? book.nodes[focus].depth : 0
  const focusParentId = focus ? book.nodes[focus].parent : null

  const speakCurrent = async (nodeId: string) => {
    const node = book.nodes[nodeId]
    if (!node?.text) return
    setSpeaking(nodeId)
    try { await speak(node.text, settings.tts) }
    catch (e) { console.error('TTS', e) }
    finally {
      // Only clear if a newer utterance has not already taken over.
      if (useStore.getState().speaking === nodeId) setSpeaking(null)
    }
  }

  const colRefs = useRef<Map<number, HTMLDivElement>>(new Map())
  useEffect(() => {
    const el = colRefs.current.get(focusDepth)
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
  }, [focusDepth, focus])

  const floatNav = (dir: -1 | 1) => {
    if (!leafNav) return
    const targetId = leafNav.ids[leafNav.focusIdx + dir]
    if (!targetId) return
    stopSpeaking(); setSpeaking(null); setFocus(targetId)
    if (settings.paraNavMode === 'tts') void speakCurrent(targetId)
  }

  return (
    <>
    <div className="miller">
      {columns.map((col, ci) => {
        const level = col.ids.length ? book.nodes[col.ids[0]].level : 0
        const focusedId = chain[ci]?.id
        const focusIdx = focusedId ? col.ids.indexOf(focusedId) : -1
        const isLeafCol = col.ids.length > 0 && book.nodes[col.ids[0]].kind === 'leaf'

        const hasPrev = isLeafCol && focusIdx > 0
        const hasNext = isLeafCol && focusIdx < col.ids.length - 1

        return (
          <div
            key={col.parentId || 'root'}
            ref={(el) => { if (el) colRefs.current.set(ci, el); else colRefs.current.delete(ci) }}
            className={[
              'column',
              ci === focusDepth ? 'focused-col' : '',
              isLeafCol ? 'reader-col' : '',
            ].filter(Boolean).join(' ')}
          >
            <div className="column-head">
              {isLeafCol && focusIdx !== -1 ? (
                <div className="reader-nav">
                  <span className="reader-pos">
                    {LEVEL_NAMES[level] ?? `Level ${level}`} &middot; {focusIdx + 1} / {col.ids.length}
                  </span>
                  <div className="reader-nav-btns">
                    <button
                      className="nav-arrow"
                      disabled={!hasPrev}
                      onClick={() => { stopSpeaking(); setSpeaking(null); setFocus(col.ids[focusIdx - 1]) }}
                      title="Previous (Alt+Up)"
                    >&#8592;</button>
                    <button
                      className="nav-arrow tts-col-btn"
                      onClick={() => void speakCurrent(col.ids[focusIdx])}
                      title="Read aloud"
                    >🔊</button>
                    <button
                      className="nav-arrow"
                      disabled={!hasNext}
                      onClick={() => { stopSpeaking(); setSpeaking(null); setFocus(col.ids[focusIdx + 1]) }}
                      title="Next (Alt+Down)"
                    >&#8594;</button>
                  </div>
                </div>
              ) : (
                `${LEVEL_NAMES[level] ?? `Level ${level}`} · ${col.ids.length}`
              )}
            </div>

            {isLeafCol && focusIdx !== -1 ? (
              // Reader mode: only the focused card, with left/right tap zones
              <div className="reader-stage">
                <button
                  className="reader-zone left"
                  disabled={!hasPrev}
                  onClick={() => { stopSpeaking(); setSpeaking(null); setFocus(col.ids[focusIdx - 1]) }}
                  aria-label="Previous"
                />
                <Card
                  key={col.ids[focusIdx]}
                  node={book.nodes[col.ids[focusIdx]]}
                  compact={false}
                  isReader
                  isParent={col.ids[focusIdx] === focusParentId}
                />
                <button
                  className="reader-zone right"
                  disabled={!hasNext}
                  onClick={() => { stopSpeaking(); setSpeaking(null); setFocus(col.ids[focusIdx + 1]) }}
                  aria-label="Next"
                />
              </div>
            ) : (
              col.ids.map((id, idx) => {
                const compact =
                  focusIdx !== -1 && Math.abs(idx - focusIdx) > 1 && !pinned.has(id)
                return (
                  <Card
                    key={id}
                    node={book.nodes[id]}
                    compact={compact}
                    isParent={id === focusParentId}
                  />
                )
              })
            )}
          </div>
        )
      })}
    </div>
    {leafNav && (
      <div className="float-nav">
        <button
          className="float-nav-btn"
          disabled={!leafNav.hasPrev}
          onClick={() => floatNav(-1)}
          title="Previous paragraph"
        >↑</button>
        <button
          className="float-nav-btn"
          onClick={() => setSidebar(true, 'favorites')}
          title="Favorites"
        >★</button>
        <button
          className="float-nav-btn"
          disabled={!leafNav.hasNext}
          onClick={() => floatNav(1)}
          title="Next paragraph"
        >↓</button>
        <button
          className="float-nav-btn"
          disabled={!leafNav.hasNext}
          onClick={() => {
            const lastId = leafNav.ids[leafNav.ids.length - 1]
            stopSpeaking(); setSpeaking(null); setFocus(lastId)
            if (settings.paraNavMode === 'tts') void speakCurrent(lastId)
          }}
          title="Jump to last paragraph"
        >⤓</button>
      </div>
    )}
    </>
  )
}
