import { useMemo } from 'react'
import { useStore } from '../store'
import { ancestors } from '../nav'
import { Card } from './Card'

const LEVEL_NAMES = ['Raw content', 'Book', 'Chapter', 'Section', 'Subsection', 'Sub-subsection']

/**
 * One column per open level. The chain of columns follows the focused card's ancestry, so
 * moving focus sideways re-renders at most one column — this is the fast path.
 */
export function Miller() {
  const book = useStore((s) => s.book)!
  const expanded = useStore((s) => s.expanded)
  const focus = useStore((s) => s.focus)

  const columns = useMemo(() => {
    // The spine is the focused node's ancestry, top-down, plus the node itself.
    const chain = focus ? [...ancestors(book, focus).reverse(), book.nodes[focus]] : [book.nodes[book.rootId]]
    const cols: { parentId: string; ids: string[] }[] = []
    cols.push({ parentId: '', ids: [book.rootId] })
    for (const node of chain) {
      if (!node.children.length || !expanded.has(node.id)) break
      cols.push({ parentId: node.id, ids: node.children })
    }
    return cols
  }, [book, expanded, focus])

  const focusDepth = focus ? book.nodes[focus].depth : 0

  return (
    <div className="miller">
      {columns.map((col, ci) => {
        const level = col.ids.length ? book.nodes[col.ids[0]].level : 0
        return (
          <div key={col.parentId || 'root'} className={`column${ci === focusDepth ? ' focused-col' : ''}`}>
            <div className="column-head">
              {LEVEL_NAMES[level] ?? `Level ${level}`} · {col.ids.length}
            </div>
            {col.ids.map((id) => (
              <Card key={id} node={book.nodes[id]} />
            ))}
          </div>
        )
      })}
    </div>
  )
}
