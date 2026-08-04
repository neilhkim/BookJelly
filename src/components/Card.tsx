import { memo, useEffect, useRef, useState } from 'react'
import type { BookNode, Highlight } from '../types'
import { useStore } from '../store'
import { VARIANT_BUTTONS, VARIANT_LABELS } from '../llm/prompts'
import { speak, stopSpeaking } from '../tts'

interface Props {
  node: BookNode
  compact?: boolean
  isParent?: boolean
  isReader?: boolean
  variant?: 'column' | 'mm'
  onDragStart?: (e: React.PointerEvent) => void
  dragging?: boolean
}

function renderWithHighlights(text: string, highlights: Highlight[]): React.ReactNode[] {
  if (!highlights.length) return [text]
  const ranges: { start: number; end: number }[] = []
  for (const h of highlights) {
    let i = 0
    while (true) {
      const pos = text.indexOf(h.text, i)
      if (pos === -1) break
      ranges.push({ start: pos, end: pos + h.text.length })
      i = pos + 1
    }
  }
  if (!ranges.length) return [text]
  ranges.sort((a, b) => a.start - b.start)
  const merged: { start: number; end: number }[] = []
  for (const r of ranges) {
    if (merged.length && r.start < merged[merged.length - 1].end) {
      merged[merged.length - 1].end = Math.max(merged[merged.length - 1].end, r.end)
    } else {
      merged.push({ ...r })
    }
  }
  const result: React.ReactNode[] = []
  let pos = 0
  for (const { start, end } of merged) {
    if (start > pos) result.push(text.slice(pos, start))
    result.push(<mark key={start}>{text.slice(start, end)}</mark>)
    pos = end
  }
  if (pos < text.length) result.push(text.slice(pos))
  return result
}

function LeafBody({ node, highlights }: { node: BookNode; highlights: Highlight[] }) {
  if (node.leafKind === 'figure') {
    return (
      <div>
        <img src={node.src} alt={node.alt ?? ''} />
        {node.text ? <div style={{ color: 'var(--dim)', fontSize: 12 }}>{node.text}</div> : null}
      </div>
    )
  }
  if (node.html) return <div dangerouslySetInnerHTML={{ __html: node.html }} />
  if (!node.text) return null
  const paras = node.text.split(/\n\n+/)
  return (
    <>
      {paras.map((para, i) => (
        <p key={i} className="leaf-para">
          {renderWithHighlights(para, highlights)}
        </p>
      ))}
    </>
  )
}

function CardInner({
  node,
  compact = false,
  isParent = false,
  isReader = false,
  variant = 'column',
  onDragStart,
  dragging,
}: Props) {
  const focus = useStore((s) => s.focus)
  const expanded = useStore((s) => s.expanded)
  const variants = useStore((s) => s.variants[node.id])
  const faceIdx = useStore((s) => s.face[node.id] ?? 0)
  const fav = useStore((s) => s.ui[node.id]?.favorite ?? false)
  const isRead = useStore((s) => s.ui[node.id]?.read ?? false)
  const paraType = useStore((s) => s.paraTypes[node.id])
  const contextMenu = useStore((s) => s.contextMenu)
  const pinned = useStore((s) => s.pinned)
  const nodeHighlights = useStore((s) => s.highlights[node.id] ?? [])
  const speaking = useStore((s) => s.speaking)
  const settings = useStore((s) => s.settings)

  const setFocus = useStore((s) => s.setFocus)
  const toggleExpand = useStore((s) => s.toggleExpand)
  const collapseAllBelow = useStore((s) => s.collapseAllBelow)
  const toggleFavorite = useStore((s) => s.toggleFavorite)
  const toggleRead = useStore((s) => s.toggleRead)
  const togglePin = useStore((s) => s.togglePin)
  const requestVariant = useStore((s) => s.requestVariant)
  const setFace = useStore((s) => s.setFace)
  const setNote = useStore((s) => s.setNote)
  const setContextMenu = useStore((s) => s.setContextMenu)
  const addHighlight = useStore((s) => s.addHighlight)
  const setSpeaking = useStore((s) => s.setSpeaking)
  const untilHereSlot = useStore((s) => s.untilHere[node.id])
  const fromHereSlot = useStore((s) => s.fromHere[node.id])
  const spoke = useStore((s) => s.spoke)
  const setSpokeAdd = useStore((s) => s.setSpokeAdd)
  const spokeClear = useStore((s) => s.spokeClear)
  const summarizeUntilHere = useStore((s) => s.summarizeUntilHere)
  const summarizeFromHere = useStore((s) => s.summarizeFromHere)

  const isFocused = focus === node.id
  const isOpen = expanded.has(node.id)
  const hasKids = node.children.length > 0
  const isPinned = pinned.has(node.id)
  const isSpeakingNow = speaking === node.id
  const isSpoke = spoke.has(node.id)
  const ref = useRef<HTMLDivElement>(null)
  const [sel, setSel] = useState<{ text: string; x: number; y: number } | null>(null)

  useEffect(() => {
    if (isFocused) ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [isFocused])

  useEffect(() => {
    if (isParent) ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'nearest' })
  }, [isParent])

  useEffect(() => {
    const clear = () => setSel(null)
    window.addEventListener('mousedown', clear)
    return () => window.removeEventListener('mousedown', clear)
  }, [])

  const faces = variants ?? []
  const isLeaf = node.kind === 'leaf'

  const book = useStore((s) => s.book)
  const parentKindLabel = (() => {
    if (!book || !isLeaf) return ''
    const p = node.parent ? book.nodes[node.parent] : null
    if (!p) return ''
    return p.kind === 'chapter' ? 'chapter' : 'section'
  })()
  const idx = Math.min(faceIdx, Math.max(0, faces.length - 1))
  const face = isLeaf ? (faceIdx === 0 ? undefined : faces[faceIdx - 1]) : faces[idx]
  const dots = isLeaf
    ? ['Raw', ...faces.map((f) => VARIANT_LABELS[f.kind])]
    : faces.map((f) => VARIANT_LABELS[f.kind])

  const handleVariantAction = (b: (typeof VARIANT_BUTTONS)[number]) => {
    const raw = faces.findIndex((f) => f.kind === b.kind)
    const i = isLeaf ? raw + 1 : raw
    const has = faces.some((f) => f.kind === b.kind)
    if (b.kind === 'note') {
      if (raw === -1) setNote(node.id, '')
      else setFace(node.id, i)
      return
    }
    if (has && b.kind !== 'regen') setFace(node.id, i)
    else void requestVariant(node.id, b.kind)
  }

  const speakCard = async () => {
    if (isSpeakingNow) {
      stopSpeaking()
      setSpeaking(null)
      setSpokeAdd(node.id)
      return
    }
    if (isSpoke) {
      spokeClear(node.id)
      return
    }
    const text = face?.text ?? (isLeaf ? (node.text ?? '') : '')
    if (!text.trim()) return
    setSpeaking(node.id)
    try {
      await speak(text, settings.tts)
    } catch (e) {
      console.error('TTS error', e)
    } finally {
      if (useStore.getState().speaking === node.id) {
        setSpeaking(null)
        setSpokeAdd(node.id)
      }
    }
  }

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
    if (isLeaf) return <LeafBody node={node} highlights={nodeHighlights} />
    if (node.kind === 'root') return <div className="empty">Book metadata — chapters branch to the right.</div>
    return <div className="empty">Right-click to generate a summary.</div>
  }

  const showHead = compact || !(isLeaf && faceIdx === 0) || variant === 'mm' || isReader
  const showCtxMenu = contextMenu?.nodeId === node.id

  const cardClass = [
    'card',
    variant === 'mm' ? 'mm' : '',
    isFocused ? 'focused' : '',
    isParent ? 'mother-active' : '',
    isLeaf ? 'leaf' : '',
    dragging ? 'dragging' : '',
    compact ? 'compact' : '',
    isReader ? 'reader-card' : '',
    isSpeakingNow ? 'speaking' : '',
    isSpoke && !isSpeakingNow ? 'spoke' : '',
    isRead ? 'read' : '',
  ]
    .filter(Boolean)
    .join(' ')

  const onBodyMouseUp = () => {
    const selection = window.getSelection()
    const text = selection?.toString().trim()
    if (text && text.length > 1 && selection?.rangeCount) {
      const range = selection.getRangeAt(0)
      const rect = range.getBoundingClientRect()
      setSel({ text, x: rect.left + rect.width / 2, y: rect.top })
    }
  }

  return (
    <div
      ref={ref}
      className={cardClass}
      onPointerDown={() => { if (!isFocused) setFocus(node.id) }}
      onContextMenu={(e) => {
        e.preventDefault()
        if (node.kind !== 'root') setContextMenu({ nodeId: node.id, x: e.clientX, y: e.clientY })
      }}
    >
      {showHead ? (
        <div
          className="card-head"
          onPointerDown={compact ? undefined : onDragStart}
          onDoubleClick={() => hasKids && toggleExpand(node.id)}
        >
          <span className="lv">{node.level || '¶'}</span>
          {!compact && paraType ? <span className={`ptype ${paraType}`}>{paraType}</span> : null}
          <span className="name" title={node.title}>
            {isLeaf && node.leafKind !== 'para' ? `[${node.leafKind}] ` : ''}
            {node.title}
          </span>
          {fav ? <span style={{ color: 'var(--fav)', fontSize: 11 }}>★</span> : null}
        </div>
      ) : null}

      {!compact ? (
        <>
          <div
            className={`card-body${isLeaf && !face ? ' verbatim' : ''}`}
            onMouseUp={isLeaf ? onBodyMouseUp : undefined}
          >
            {body()}
          </div>

          {dots.length > 1 ? (
            <div className="faces">
              <div className="dots">
                {dots.map((label, i) => (
                  <span
                    key={label + i}
                    className="dot"
                    data-on={i === faceIdx}
                    onClick={(e) => { e.stopPropagation(); setFace(node.id, i) }}
                  >
                    {label}
                  </span>
                ))}
              </div>
              <span><kbd>[</kbd> <kbd>]</kbd></span>
            </div>
          ) : null}

          {untilHereSlot ? (
            <div className="until-here-result">
              <div className="until-here-label">✦ {parentKindLabel} until here</div>
              <span className={untilHereSlot.pending ? 'spin' : undefined}>{untilHereSlot.text}</span>
              {untilHereSlot.error ? <div className="err">{untilHereSlot.error}</div> : null}
            </div>
          ) : null}

          {fromHereSlot ? (
            <div className="until-here-result">
              <div className="until-here-label">✦ {parentKindLabel} from here to end</div>
              <span className={fromHereSlot.pending ? 'spin' : undefined}>{fromHereSlot.text}</span>
              {fromHereSlot.error ? <div className="err">{fromHereSlot.error}</div> : null}
            </div>
          ) : null}

          {node.kind !== 'root' ? (
            <div className="card-quickbar">
              {VARIANT_BUTTONS.slice(0, 5).map((b) => (
                <button
                  key={b.kind}
                  title={b.title}
                  onClick={(e) => { e.stopPropagation(); handleVariantAction(b) }}
                >
                  {b.quick}
                </button>
              ))}
              <button
                title={fav ? 'Unfavorite' : 'Favorite'}
                data-on={fav}
                onClick={(e) => { e.stopPropagation(); toggleFavorite(node.id) }}
              >
                ★
              </button>
              <button
                title={isSpeakingNow ? 'Stop speaking' : 'Read aloud'}
                data-on={isSpeakingNow}
                className="tts-btn"
                onClick={(e) => { e.stopPropagation(); void speakCard() }}
              >
                {isSpeakingNow ? '⏹' : '🔊'}
              </button>
              <button
                title={isRead ? 'Mark as unread (Enter)' : 'Mark as read by eye (Enter)'}
                data-on={isRead}
                className="read-btn"
                onClick={(e) => { e.stopPropagation(); toggleRead(node.id) }}
              >
                ✓
              </button>
              {isLeaf && parentKindLabel ? (
                <>
                  <button
                    title={`Summarize this ${parentKindLabel} up to here`}
                    className="until-here-btn"
                    data-on={!!untilHereSlot}
                    onClick={(e) => { e.stopPropagation(); void summarizeUntilHere(node.id) }}
                  >
                    ↑S
                  </button>
                  <button
                    title={`Summarize this ${parentKindLabel} from here to end`}
                    className="until-here-btn"
                    data-on={!!fromHereSlot}
                    onClick={(e) => { e.stopPropagation(); void summarizeFromHere(node.id) }}
                  >
                    ↓S
                  </button>
                </>
              ) : null}
            </div>
          ) : null}
        </>
      ) : null}

      {showCtxMenu ? (
        <div
          className="ctx-menu"
          style={{ top: contextMenu.y, left: contextMenu.x }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {VARIANT_BUTTONS.map((b, i) => {
            const has = faces.some((f) => f.kind === b.kind)
            return (
              <div
                key={b.kind}
                className="ctx-item"
                data-has={has}
                onClick={() => { handleVariantAction(b); setContextMenu(null) }}
              >
                <kbd className="ctx-key">{i + 1}</kbd>
                <span className="ctx-label">{b.label}</span>
              </div>
            )
          })}
          <div className="ctx-sep" />
          <div
            className="ctx-item"
            data-has={fav}
            onClick={() => { toggleFavorite(node.id); setContextMenu(null) }}
          >
            <kbd className="ctx-key">f</kbd>
            <span className="ctx-label">{fav ? '★ Unfavorite' : '☆ Favorite'}</span>
          </div>
          {hasKids ? (
            <>
              <div className="ctx-item" onClick={() => { toggleExpand(node.id); setContextMenu(null) }}>
                <kbd className="ctx-key">↵</kbd>
                <span className="ctx-label">{isOpen ? '◂ Close' : '▸ Open'}</span>
              </div>
              <div className="ctx-item" onClick={() => { collapseAllBelow(node.id); setContextMenu(null) }}>
                <kbd className="ctx-key">c</kbd>
                <span className="ctx-label">Collapse below</span>
              </div>
            </>
          ) : null}
          <div className="ctx-sep" />
          <div
            className="ctx-item"
            data-has={isPinned}
            onClick={() => { togglePin(node.id); setContextMenu(null) }}
          >
            <kbd className="ctx-key">📌</kbd>
            <span className="ctx-label">{isPinned ? 'Unpin' : 'Pin (keep expanded)'}</span>
          </div>
        </div>
      ) : null}

      {sel ? (
        <button
          className="hl-btn"
          style={{ left: sel.x, top: sel.y }}
          onMouseDown={(e) => {
            e.preventDefault()
            e.stopPropagation()
            addHighlight(node.id, sel.text)
            setSel(null)
            window.getSelection()?.removeAllRanges()
          }}
        >
          ◆ Highlight
        </button>
      ) : null}
    </div>
  )
}

export const Card = memo(CardInner)
