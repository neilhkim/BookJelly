import { useMemo } from 'react'
import { useStore } from '../store'
import { ancestors } from '../nav'
import { Card } from './Card'

const LEVEL_NAMES = ['Raw content', 'Book', 'Chapter', 'Section', 'Subsection', 'Sub-subsection']

/**
 * One column per open level. For each column, only the card at the focused ancestor
 * position and its immediate neighbours (±1) are shown expanded — the rest are compact
 * (header-only), unless manually pinned open.
 *
 * The leaf column (raw text) shows only N−1, N, N+1 in reader flip-through mode.
 */
export function Miller() {
  const book = useStore((s) => s.book)!
  const expanded = useStore((s) => s.expanded)
  const focus = useStore((s) => s.focus)
  const pinned = useStore((s) => s.pinned)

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

  const focusDepth = focus ? book.nodes[focus].depth : 0
  const focusParentId = focus ? book.nodes[focus].parent : null

  return (
    <div className="miller">
      {columns.map((col, ci) => {
        const level = col.ids.length ? book.nodes[col.ids[0]].level : 0
        const focusedId = chain[ci]?.id
        const focusIdx = focusedId ? col.ids.indexOf(focusedId) : -1
        const isLeafCol = col.ids.length > 0 && book.nodes[col.ids[0]].kind === 'leaf'

        // In leaf (reader) mode only render the ±1 window.
        const visibleIds = isLeafCol && focusIdx !== -1
          ? col.ids.filter((_, i) => Math.abs(i - focusIdx) <= 1)
          : col.ids

        return (
          <div
            key={col.parentId || 'root'}
            className={[
              'column',
              ci === focusDepth ? 'focused-col' : '',
              isLeafCol ? 'reader-col' : '',
            ].filter(Boolean).join(' ')}
          >
            <div className="column-head">
              {isLeafCol && focusIdx !== -1
                ? `${LEVEL_NAMES[level] ?? `Level ${level}`} · ${focusIdx + 1} of ${col.ids.length}`
                : `${LEVEL_NAMES[level] ?? `Level ${level}`} · ${col.ids.length}`}
            </div>
            {visibleIds.map((id) => {
              const idx = col.ids.indexOf(id)
              const compact =
                focusIdx !== -1 &&
                Math.abs(idx - focusIdx) > 1 &&
                !pinned.has(id)
              const isParent = id === focusParentId
              return (
                <Card
                  key={id}
                  node={book.nodes[id]}
                  compact={compact}
                  isParent={isParent}
                />
              )
            })}
          </div>
        )
      })}
    </div>
  )
}
