import type { Book, BookNode, Highlight, Variant, VariantKind } from '../types'
import { VARIANT_LABELS } from '../llm/prompts'

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function slug(title: string, idx: number): string {
  return `s${idx}-${title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}`
}

const VARIANT_ORDER: VariantKind[] = ['summary', 'regen', 'eli5', 'translate', 'bullets', 'words', 'examples', 'note']

function variantLabel(kind: VariantKind): string {
  if (kind === 'regen') return 'Summary (regenerated)'
  return VARIANT_LABELS[kind] ?? kind
}

function renderVariants(variants: Variant[]): string {
  const sorted = VARIANT_ORDER
    .map((k) => variants.find((v) => v.kind === k))
    .filter((v): v is Variant => !!v && !v.pending && !v.error && !!v.text.trim())
  if (!sorted.length) return ''

  const items = sorted.map((v) => {
    const body = v.text
      .split(/\n\n+/)
      .map((chunk) => chunk.trim())
      .filter(Boolean)
      .map((chunk) => {
        if (chunk.startsWith('- ') || chunk.startsWith('* ')) {
          const lis = chunk.split('\n').map((l) => `<li>${esc(l.replace(/^[-*]\s*/, ''))}</li>`).join('')
          return `<ul>${lis}</ul>`
        }
        return `<p>${esc(chunk)}</p>`
      })
      .join('')
    return (
      `<details class="ai">` +
      `<summary><span class="ai-label">${esc(variantLabel(v.kind))}</span></summary>` +
      `<div class="ai-body">${body}</div>` +
      `</details>`
    )
  })

  return `<div class="ai-panels">\n${items.join('\n')}\n</div>\n`
}

function renderHighlightsInText(text: string, highlights: Highlight[]): string {
  if (!highlights.length) return esc(text)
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
  ranges.sort((a, b) => a.start - b.start)
  const merged: { start: number; end: number }[] = []
  for (const r of ranges) {
    if (merged.length && r.start < merged[merged.length - 1].end) {
      merged[merged.length - 1].end = Math.max(merged[merged.length - 1].end, r.end)
    } else {
      merged.push({ ...r })
    }
  }
  let out = ''
  let pos = 0
  for (const { start, end } of merged) {
    out += esc(text.slice(pos, start))
    out += `<mark>${esc(text.slice(start, end))}</mark>`
    pos = end
  }
  out += esc(text.slice(pos))
  return out
}

const CSS = `
  *, *::before, *::after { box-sizing: border-box; }
  html {
    font-size: clamp(16px, 2.2vw, 19px);
    scroll-behavior: smooth;
  }
  body {
    font-family: ui-serif, Georgia, 'Palatino Linotype', serif;
    line-height: 1.82;
    color: #1a1a1a;
    background: #fafaf8;
    margin: 0;
    padding: 1.5rem 1rem 4rem;
  }
  main { max-width: 68ch; margin: 0 auto; }
  h1 { font-size: clamp(1.5rem, 5vw, 2.1rem); margin: 0 0 0.2em; line-height: 1.2; }
  .author { color: #666; margin: 0 0 2.5rem; font-style: italic; }
  h2 { font-size: clamp(1.15rem, 3.5vw, 1.5rem); margin: 2.5rem 0 0.9rem; border-bottom: 1px solid #ddd; padding-bottom: 0.3em; line-height: 1.3; }
  h3 { font-size: clamp(1rem, 3vw, 1.2rem); margin: 1.8rem 0 0.7rem; line-height: 1.3; }
  h4, h5, h6 { font-size: 1rem; margin: 1.4rem 0 0.5rem; }
  p { margin: 0 0 1.1em; }
  pre { background: #f0f0ee; border-radius: 8px; padding: 1em; overflow-x: auto; font-size: 0.82rem; -webkit-overflow-scrolling: touch; }
  blockquote { margin: 1em 0; padding: 0.5em 1em; border-left: 3px solid #ccc; color: #555; }
  table { border-collapse: collapse; width: 100%; margin: 1em 0; font-size: 0.88rem; display: block; overflow-x: auto; -webkit-overflow-scrolling: touch; }
  td, th { border: 1px solid #ccc; padding: 0.5em 0.7em; text-align: left; white-space: nowrap; }
  th { background: #f0f0ee; }
  img { max-width: 100%; height: auto; display: block; margin: 0.5em 0; }
  ul, ol { padding-left: 1.4em; margin: 0 0 1em; }
  li { margin-bottom: 0.3em; }
  mark { background: #fff0a0; border-radius: 2px; padding: 0 2px; }
  a { color: #2563be; }
  a:visited { color: #7c3aed; }

  /* ── table of contents ── */
  .toc {
    margin: 0 0 2.5rem;
    border: 1px solid #d5d0c8;
    border-radius: 10px;
    font-family: ui-sans-serif, system-ui, sans-serif;
    overflow: hidden;
  }
  .toc summary {
    cursor: pointer;
    padding: 14px 16px;
    font-size: 0.85rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: #555;
    list-style: none;
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 48px;
    -webkit-tap-highlight-color: transparent;
    user-select: none;
  }
  .toc summary::before { content: '▸'; }
  .toc[open] summary::before { content: '▾'; }
  .toc-list {
    padding: 0 0 10px;
    margin: 0;
    list-style: none;
    border-top: 1px solid #e8e4de;
  }
  .toc-list li { margin: 0; }
  .toc-list a {
    display: block;
    padding: 9px 16px;
    font-size: 0.9rem;
    color: #2a2520;
    text-decoration: none;
    border-bottom: 1px solid #f0ece6;
    min-height: 44px;
    display: flex;
    align-items: center;
  }
  .toc-list a:active { background: #edeae4; }
  .toc-list .toc-sec {
    padding-left: 32px;
    font-size: 0.82rem;
    color: #6b6355;
    min-height: 40px;
  }

  /* ── AI panels ── */
  .ai-panels { margin: 1em 0 1.8em; display: flex; flex-direction: column; gap: 6px; }
  details.ai {
    border: 1px solid #d5d0c8;
    border-radius: 8px;
    background: #f5f3ef;
    font-family: ui-sans-serif, system-ui, sans-serif;
    overflow: hidden;
  }
  details.ai summary {
    cursor: pointer;
    padding: 0 14px;
    min-height: 48px;
    display: flex;
    align-items: center;
    gap: 8px;
    -webkit-tap-highlight-color: transparent;
    user-select: none;
  }
  details.ai summary::before { content: '▸'; font-size: 0.7rem; color: #9a8f7a; flex: 0 0 auto; }
  details.ai[open] summary::before { content: '▾'; }
  .ai-label {
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
    color: #6b6355;
  }
  details.ai .ai-body {
    padding: 12px 16px 14px;
    font-size: 0.88rem;
    line-height: 1.68;
    color: #2a2520;
    border-top: 1px solid #d5d0c8;
  }
  details.ai .ai-body p { margin: 0 0 0.8em; }
  details.ai .ai-body ul { margin: 0 0 0.8em; padding-left: 1.3em; }
  details.ai .ai-body li { margin-bottom: 0.25em; }

  /* ── highlights appendix ── */
  .hl-sidebar {
    margin-top: 4rem;
    padding-top: 2rem;
    border-top: 2px solid #ddd;
    font-family: ui-sans-serif, system-ui, sans-serif;
  }
  .hl-sidebar h2 { font-family: inherit; font-size: 1rem; color: #555; border: none; margin: 0 0 1rem; }
  .hl-item { margin-bottom: 1rem; padding: 12px 14px; background: #f5f3ef; border-radius: 8px; border-left: 3px solid #c9a84c; }
  .hl-item blockquote { border: none; padding: 0; margin: 0 0 5px; color: #2a2520; font-size: 0.9rem; font-style: italic; }
  .hl-item .hl-source { font-size: 0.75rem; color: #888; }

  /* ── back-to-top ── */
  .back-top {
    position: fixed;
    bottom: 20px;
    right: 16px;
    width: 48px;
    height: 48px;
    border-radius: 50%;
    background: #2563be;
    color: #fff;
    font-size: 1.2rem;
    display: flex;
    align-items: center;
    justify-content: center;
    text-decoration: none;
    box-shadow: 0 3px 12px rgba(0,0,0,0.25);
    -webkit-tap-highlight-color: transparent;
    opacity: 0.85;
    z-index: 100;
  }
  .back-top:active { opacity: 1; transform: scale(0.96); }

  @media (max-width: 480px) {
    body { padding: 1rem 0.75rem 5rem; }
    h2 { margin-top: 2rem; }
    .toc-list a { padding: 10px 14px; }
  }

  @media (prefers-color-scheme: dark) {
    body { background: #141414; color: #e0ddd8; }
    h2 { border-color: #333; }
    pre, th { background: #1e1e1e; }
    blockquote { color: #aaa; border-color: #444; }
    td, th { border-color: #333; }
    mark { background: #6b5a00; color: #fff0c0; }
    a { color: #7aabf8; }
    a:visited { color: #c4a0ff; }
    .toc { border-color: #3a342c; }
    .toc summary { color: #9a9088; }
    .toc-list { border-color: #2a2420; }
    .toc-list a { color: #d0ccc5; border-color: #222; }
    .toc-list a:active { background: #252015; }
    .toc-list .toc-sec { color: #8a8070; }
    details.ai { background: #1c1a17; border-color: #3a342c; }
    .ai-label { color: #9a8f7a; }
    details.ai .ai-body { color: #ccc8c0; border-color: #3a342c; }
    .hl-sidebar { border-color: #333; }
    .hl-sidebar h2 { color: #888; }
    .hl-item { background: #1c1a17; border-color: #a87d20; }
    .hl-item blockquote { color: #d8d4cc; }
    .back-top { background: #3a6bc4; }
  }
`

interface TocEntry { id: string; title: string; level: 'chapter' | 'section' }

export function exportHtml(
  book: Book,
  allVariants: Record<string, Variant[]> = {},
  allHighlights: Record<string, Highlight[]> = {},
): string {
  // Pre-pass: assign anchor IDs to all chapters and sections.
  const tocEntries: TocEntry[] = []
  const nodeId2slug = new Map<string, string>()
  let slugIdx = 0
  for (const id of book.order) {
    const n = book.nodes[id]
    if (n.kind === 'chapter' || n.kind === 'section') {
      const s = slug(n.title, slugIdx++)
      nodeId2slug.set(id, s)
      tocEntries.push({ id: s, title: n.title, level: n.kind })
    }
  }

  const parts: string[] = []
  parts.push(
    `<!DOCTYPE html>\n<html lang="${esc(book.meta.language || 'en')}">\n` +
    `<head>\n<meta charset="utf-8">\n` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">\n` +
    `<meta name="theme-color" content="#fafaf8" media="(prefers-color-scheme: light)">\n` +
    `<meta name="theme-color" content="#141414" media="(prefers-color-scheme: dark)">\n` +
    `<title>${esc(book.meta.title)}</title>\n<style>${CSS}</style>\n</head>\n<body>\n`,
  )

  // Back-to-top anchor target
  parts.push(`<a id="top"></a>\n<main>\n`)
  parts.push(`<h1>${esc(book.meta.title)}</h1>\n`)
  if (book.meta.creator) parts.push(`<p class="author">${esc(book.meta.creator)}</p>\n`)

  // Table of contents
  if (tocEntries.length) {
    parts.push(`<details class="toc" open>\n<summary>Contents</summary>\n<ul class="toc-list">\n`)
    for (const e of tocEntries) {
      const cls = e.level === 'section' ? ' class="toc-sec"' : ''
      parts.push(`<li><a href="#${e.id}"${cls}>${esc(e.title)}</a></li>\n`)
    }
    parts.push(`</ul>\n</details>\n`)
  }

  const walk = (node: BookNode) => {
    if (node.kind === 'root') {
      node.children.forEach((id) => walk(book.nodes[id]))
      return
    }

    if (node.kind === 'chapter') {
      const id = nodeId2slug.get(node.id) ?? ''
      parts.push(`\n<h2 id="${id}">${esc(node.title)}</h2>\n`)
      parts.push(renderVariants(allVariants[node.id] ?? []))
      node.children.forEach((id) => walk(book.nodes[id]))
      return
    }

    if (node.kind === 'section') {
      const id = nodeId2slug.get(node.id) ?? ''
      const h = Math.min(node.level + 1, 6)
      parts.push(`<h${h} id="${id}">${esc(node.title)}</h${h}>\n`)
      parts.push(renderVariants(allVariants[node.id] ?? []))
      node.children.forEach((id) => walk(book.nodes[id]))
      return
    }

    if (node.kind === 'leaf') {
      if (node.leafKind === 'figure') return
      const nodeHighlights = allHighlights[node.id] ?? []
      if (node.html) {
        parts.push(node.html + '\n')
      } else if (node.text) {
        for (const chunk of node.text.split(/\n\n+/)) {
          if (chunk.trim()) parts.push(`<p>${renderHighlightsInText(chunk.trim(), nodeHighlights)}</p>\n`)
        }
      }
      parts.push(renderVariants(allVariants[node.id] ?? []))
    }
  }

  walk(book.nodes[book.rootId])

  // Highlights appendix
  const allHls = Object.entries(allHighlights)
    .flatMap(([nodeId, hs]) => hs.map((h) => ({ ...h, nodeId })))
    .sort((a, b) => a.createdAt - b.createdAt)

  if (allHls.length) {
    parts.push(`\n<div class="hl-sidebar">\n<h2>&#9670; Highlights (${allHls.length})</h2>\n`)
    for (const h of allHls) {
      const node = book.nodes[h.nodeId]
      const label = node ? esc(node.title) : esc(h.nodeId)
      parts.push(
        `<div class="hl-item"><blockquote>${esc(h.text)}</blockquote>` +
        `<div class="hl-source">${label}</div></div>\n`,
      )
    }
    parts.push('</div>\n')
  }

  parts.push(`\n</main>\n`)
  parts.push(`<a href="#top" class="back-top" aria-label="Back to top">&#8679;</a>\n`)
  parts.push(`</body>\n</html>`)
  return parts.join('')
}

export function downloadHtml(
  book: Book,
  allVariants: Record<string, Variant[]> = {},
  allHighlights: Record<string, Highlight[]> = {},
): void {
  const html = exportHtml(book, allVariants, allHighlights)
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${book.meta.title.replace(/[^a-z0-9]/gi, '_').slice(0, 60)}.html`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
