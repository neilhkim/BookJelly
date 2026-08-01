import { memo, useEffect, useRef } from 'react'
import type { BookNode } from '../types'
import { useStore } from '../store'
import { VARIANT_BUTTONS, VARIANT_LABELS } from '../llm/prompts'

interface Props {
  node: BookNode
  /** `mm` cards float on the mindmap canvas and get a drag handle. */
  variant?: 'column' | 'mm'
  onDragStart?: (e: React.PointerEvent) => void
  dragging?: boolean
}

/** Verbatim leaves render their original markup; prose renders as text. */
function LeafBody({ node }: { node: BookNode }) {
  if (node.leafKind === 'figure') {
    return (
      <div>
        <img src={node.src} alt={node.alt ?? ''} />
        {node.text ? <div style={{ color: 'var(--dim)', fontSize: 12 }}>{node.text}</div> : null}
      </div>
    )
  }
  if (node.html) {
    // Source markup from the user's own local epub file.
    return <div dangerouslySetInnerHTML={{ __html: node.html }} />
  }
  return <>{node.text}</>
}

function CardInner({ node, variant = 'column', onDragStart, dragging }: Props) {
  const focus = useStore((s) => s.focus)
  const expanded = useStore((s) => s.expanded)
  const variants = useStore((s) => s.variants[node.id])
  const faceIdx = useStore((s) => s.face[node.id] ?? 0)
  const fav = useStore((s) => s.ui[node.id]?.favorite ?? false)
  const paraType = useStore((s) => s.paraTypes[node.id])

  const setFocus = useStore((s) => s.setFocus)
  const toggleExpand = useStore((s) => s.toggleExpand)
  const collapseAllBelow = useStore((s) => s.collapseAllBelow)
  const toggleFavorite = useStore((s) => s.toggleFavorite)
  const requestVariant = useStore((s) => s.requestVariant)
  const setFace = useStore((s) => s.setFace)
  const setNote = useStore((s) => s.setNote)

  const isFocused = focus === node.id
  const isOpen = expanded.has(node.id)
  const hasKids = node.children.length > 0
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (isFocused) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [isFocused])

  const faces = variants ?? []
  const isLeaf = node.kind === 'leaf'
  // A leaf's verbatim text is face 0, so variants never strand the source out of reach.
  const faceList: (typeof faces)[number][] = isLeaf ? faces : faces
  const idx = Math.min(faceIdx, Math.max(0, (isLeaf ? faces.length : faces.length) - 1))
  const face = isLeaf ? (faceIdx === 0 ? undefined : faces[faceIdx - 1]) : faceList[idx]
  /** Dot labels, including the implicit Raw face on leaves. */
  const dots = isLeaf ? ['Raw', ...faces.map((f) => VARIANT_LABELS[f.kind])] : faces.map((f) => VARIANT_LABELS[f.kind])

  const body = () => {
    if (face?.kind === 'note') {
      return (
        <textarea
          value={face.text}
          placeholder="Your note on this card…"
          onChange={(e) => setNote(node.id, e.target.value)}
          onKeyDown={(e) => e.stopPropagation()}
        />
      )
    }
    if (face) {
      return (
        <>
          <span className={face.pending ? 'spin' : undefined}>{face.text}</span>
          {face.error ? <div className="err">{face.error}</div> : null}
        </>
      )
    }
    if (isLeaf) return <LeafBody node={node} />
    if (node.kind === 'root') {
      return <div className="empty">Book metadata — chapters branch to the right.</div>
    }
    return <div className="empty">No summary yet. Focus this card to generate one.</div>
  }

  return (
    <div
      ref={ref}
      className={[
        'card',
        variant === 'mm' ? 'mm' : '',
        isFocused ? 'focused' : '',
        isLeaf ? 'leaf' : '',
        dragging ? 'dragging' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      onPointerDown={() => {
        if (!isFocused) setFocus(node.id)
      }}
    >
      <div
        className="card-head"
        onPointerDown={onDragStart}
        onDoubleClick={() => hasKids && toggleExpand(node.id)}
      >
        <span className="lv">{node.level}</span>
        {paraType ? <span className={`ptype ${paraType}`}>{paraType}</span> : null}
        <span className="name" title={node.title}>
          {isLeaf && node.leafKind !== 'para' ? `[${node.leafKind}] ` : ''}
          {node.title}
        </span>
        <button
          className="icon"
          data-on={fav}
          title="Favorite (f)"
          onClick={(e) => {
            e.stopPropagation()
            toggleFavorite(node.id)
          }}
        >
          {fav ? '★' : '☆'}
        </button>
        {hasKids ? (
          <>
            <button
              className="icon"
              title="Collapse everything below (c)"
              onClick={(e) => {
                e.stopPropagation()
                collapseAllBelow(node.id)
              }}
            >
              ⊟
            </button>
            <button
              className="icon"
              title={isOpen ? 'Close' : 'Open one level'}
              onClick={(e) => {
                e.stopPropagation()
                toggleExpand(node.id)
              }}
            >
              {isOpen ? '◂' : '▸'}
            </button>
          </>
        ) : null}
      </div>

      {node.kind !== 'root' ? (
        <div className="card-opts">
          {VARIANT_BUTTONS.map((b) => {
            const has = faces.some((f) => f.kind === b.kind)
            return (
              <button
                key={b.kind}
                title={b.title}
                data-has={has}
                onClick={(e) => {
                  e.stopPropagation()
                  const raw = faces.findIndex((f) => f.kind === b.kind)
                  const i = isLeaf ? raw + 1 : raw
                  if (b.kind === 'note') {
                    if (raw === -1) setNote(node.id, '')
                    else setFace(node.id, i)
                    return
                  }
                  // An existing face flips to it; regen always re-runs.
                  if (has && b.kind !== 'regen') setFace(node.id, i)
                  else void requestVariant(node.id, b.kind)
                }}
              >
                {b.label}
              </button>
            )
          })}
        </div>
      ) : null}

      <div className={`card-body${isLeaf && !face ? ' verbatim' : ''}`}>{body()}</div>

      {dots.length > 1 ? (
        <div className="faces">
          <div className="dots">
            {dots.map((label, i) => (
              <span
                key={label + i}
                className="dot"
                data-on={i === faceIdx}
                onClick={(e) => {
                  e.stopPropagation()
                  setFace(node.id, i)
                }}
              >
                {label}
              </span>
            ))}
          </div>
          <span>
            <kbd>[</kbd> <kbd>]</kbd>
          </span>
        </div>
      ) : null}
    </div>
  )
}

export const Card = memo(CardInner)
