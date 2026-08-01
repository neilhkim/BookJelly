import { useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { visibleOrder } from '../nav'
import { Card } from './Card'

const COL_W = 380
const CARD_W = 320
const GAP_Y = 14
const ROW_H = 118

interface Placed {
  id: string
  x: number
  y: number
  px?: number
  py?: number
}

/**
 * Free-form canvas. Auto-layout stacks each level in a column and centres a parent on its
 * children (classic mindmap tidy-tree, simplified); a dragged card stores an offset that
 * overrides its slot until the layout is reset.
 */
export function Mindmap() {
  const book = useStore((s) => s.book)!
  const expanded = useStore((s) => s.expanded)
  const ui = useStore((s) => s.ui)
  const setPos = useStore((s) => s.setPos)

  const [drag, setDrag] = useState<{ id: string; dx: number; dy: number } | null>(null)
  const dragMoved = useRef(false)

  const { placed, width, height } = useMemo(() => {
    const vis = new Set(visibleOrder(book, expanded))
    const base = new Map<string, { x: number; y: number }>()
    let cursorY = 0

    // Post-order walk: leaves take the next free row, parents centre on their children.
    const walk = (id: string): number => {
      const n = book.nodes[id]
      const open = expanded.has(id) && n.children.length > 0
      const kids = open ? n.children.filter((c) => vis.has(c)) : []
      let y: number
      if (!kids.length) {
        y = cursorY
        cursorY += ROW_H + GAP_Y
      } else {
        const ys = kids.map(walk)
        y = (ys[0] + ys[ys.length - 1]) / 2
      }
      base.set(id, { x: n.depth * COL_W, y })
      return y
    }
    walk(book.rootId)

    const placed: Placed[] = []
    let maxX = 0
    let maxY = 0
    for (const id of book.order) {
      const b = base.get(id)
      if (!b) continue
      const off = ui[id]?.pos
      const x = b.x + (off?.x ?? 0)
      const y = b.y + (off?.y ?? 0)
      const parent = book.nodes[id].parent
      const pb = parent ? base.get(parent) : undefined
      const pOff = parent ? ui[parent]?.pos : undefined
      placed.push({
        id,
        x,
        y,
        px: pb ? pb.x + (pOff?.x ?? 0) : undefined,
        py: pb ? pb.y + (pOff?.y ?? 0) : undefined,
      })
      maxX = Math.max(maxX, x + CARD_W)
      maxY = Math.max(maxY, y + ROW_H)
    }
    return { placed, width: maxX + 80, height: maxY + 80 }
  }, [book, expanded, ui])

  const onPointerMove = (e: React.PointerEvent) => {
    if (!drag) return
    dragMoved.current = true
    setPos(drag.id, { x: e.clientX - drag.dx, y: e.clientY - drag.dy })
  }

  return (
    <div
      className="mindmap"
      style={{ width, height }}
      onPointerMove={onPointerMove}
      onPointerUp={() => setDrag(null)}
      onPointerLeave={() => setDrag(null)}
    >
      <svg className="edges" width={width} height={height}>
        {placed.map((p) =>
          p.px === undefined ? null : (
            <path
              key={p.id}
              d={`M ${p.px + CARD_W} ${p.py! + 22} C ${p.px + CARD_W + 40} ${p.py! + 22}, ${p.x - 40} ${p.y + 22}, ${p.x} ${p.y + 22}`}
              fill="none"
              stroke="var(--line)"
              strokeWidth={1.5}
            />
          ),
        )}
      </svg>

      {placed.map((p) => (
        <div key={p.id} className="node" style={{ left: p.x, top: p.y }}>
          <Card
            node={book.nodes[p.id]}
            variant="mm"
            dragging={drag?.id === p.id}
            onDragStart={(e) => {
              // Only the header starts a drag, so text selection in the body still works.
              const cur = ui[p.id]?.pos ?? { x: 0, y: 0 }
              setDrag({ id: p.id, dx: e.clientX - cur.x, dy: e.clientY - cur.y })
            }}
          />
        </div>
      ))}
    </div>
  )
}
