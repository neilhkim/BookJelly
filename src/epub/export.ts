import type { Book, Highlight, Variant, VariantKind } from '../types'
import { VARIANT_LABELS } from '../llm/prompts'
import EMBEDDED_SCRIPT from './miniapp.js?raw'

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function variantLabel(kind: VariantKind): string {
  if (kind === 'regen') return 'Summary'
  return VARIANT_LABELS[kind] ?? kind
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


const APP_CSS = `
  *,*::before,*::after{box-sizing:border-box;}
  html{font-size:clamp(16px,2vw,18px);scroll-behavior:smooth;}
  body{margin:0;font-family:ui-serif,Georgia,'Palatino Linotype',serif;
    line-height:1.82;color:#1a1a1a;background:#fafaf8;
    display:flex;flex-direction:column;height:100vh;overflow:hidden;}
  a{color:#2563be;} a:visited{color:#7c3aed;}
  button{font-family:inherit;font-size:0.85rem;cursor:pointer;
    border:1px solid #ccc;border-radius:6px;padding:5px 12px;background:#f5f3ef;color:#333;}
  button:hover:not(:disabled){background:#e8e4de;border-color:#999;}
  button:disabled{opacity:0.4;cursor:default;}
  input,select{font-family:inherit;font-size:0.9rem;padding:5px 8px;
    border:1px solid #ccc;border-radius:6px;background:#fff;color:#1a1a1a;width:100%;}
  mark{background:#fff0a0;border-radius:2px;padding:0 2px;}

  /* â”€â”€ Top bar â”€â”€ */
  #topbar{display:flex;align-items:center;gap:8px;padding:8px 12px;
    background:#f0ece6;border-bottom:1px solid #ddd;flex:0 0 auto;}
  #book-title{font-weight:700;font-size:1rem;flex:1;min-width:0;
    overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
  #book-author{font-size:0.8rem;color:#777;white-space:nowrap;}
  .topbar-btn{padding:6px 10px;font-size:0.85rem;min-width:36px;min-height:36px;}
  #menu-btn{display:none;}

  /* â”€â”€ Layout â”€â”€ */
  #reader{display:none;flex:1;min-height:0;overflow:hidden;}
  #sidebar{width:260px;flex:0 0 260px;border-right:1px solid #ddd;
    display:flex;flex-direction:column;overflow:hidden;background:#f5f3ef;}
  #toc-head{padding:10px 14px;font-size:0.75rem;font-weight:700;
    letter-spacing:0.06em;text-transform:uppercase;color:#888;
    border-bottom:1px solid #ddd;}
  #toc-list{flex:1;overflow-y:auto;margin:0;padding:8px 0;list-style:none;}
  #toc-list a{display:block;padding:8px 14px;font-size:0.88rem;
    color:#333;text-decoration:none;border-bottom:1px solid #eee;
    min-height:40px;display:flex;align-items:center;}
  #toc-list a:hover,#toc-list a.active{background:#e8e4de;color:#1a1a1a;}
  #main-area{flex:1;display:flex;flex-direction:column;min-width:0;overflow:hidden;}
  #chapter-content{flex:1;overflow-y:auto;padding:2rem 3rem;max-width:72ch;
    margin:0 auto;width:100%;-webkit-overflow-scrolling:touch;}
  #ch-nav{flex:0 0 auto;display:flex;align-items:center;justify-content:space-between;
    gap:10px;padding:10px 16px;border-top:1px solid #ddd;background:#f5f3ef;
    font-size:0.85rem;}
  #ch-nav span{color:#888;}

  /* â”€â”€ Drop screen â”€â”€ */
  #drop-screen{flex:1;display:flex;flex-direction:column;align-items:center;
    justify-content:center;text-align:center;padding:2rem;gap:16px;}
  #drop-screen.over{background:#e8f0fe;}
  #drop-screen h1{font-size:2rem;margin:0;}
  #drop-screen p{color:#666;margin:0;}

  /* â”€â”€ Settings panel â”€â”€ */
  #settings-panel{position:fixed;top:50px;right:12px;z-index:200;
    background:#fff;border:1px solid #ccc;border-radius:10px;
    box-shadow:0 8px 30px rgba(0,0,0,0.18);padding:16px;width:320px;
    max-height:80vh;overflow-y:auto;}
  #settings-panel h3{margin:0 0 10px;font-size:0.9rem;}
  .cfg-row{display:flex;align-items:center;gap:8px;margin-bottom:8px;}
  .cfg-row label{flex:0 0 90px;font-size:0.8rem;color:#666;}
  .cfg-row input,.cfg-row select{flex:1;}

  /* â”€â”€ Content â”€â”€ */
  h2{font-size:1.4rem;margin:0 0 1rem;border-bottom:1px solid #ddd;padding-bottom:0.3em;}
  h3{font-size:1.1rem;margin:1.5rem 0 0.6rem;}
  p{margin:0 0 1.1em;}
  pre{background:#f0f0ee;border-radius:6px;padding:1em;overflow-x:auto;font-size:0.82rem;}
  blockquote{margin:1em 0;padding:0.5em 1em;border-left:3px solid #ccc;color:#555;}
  table{border-collapse:collapse;width:100%;margin:1em 0;font-size:0.88rem;
    display:block;overflow-x:auto;}
  td,th{border:1px solid #ccc;padding:0.4em 0.7em;}
  th{background:#f0f0ee;}
  img{max-width:100%;height:auto;}
  ul,ol{padding-left:1.4em;margin:0 0 1em;}

  /* â”€â”€ Paragraph wrappers â”€â”€ */
  .para-wrap{position:relative;margin:0 0 1.2em;}
  .para-wrap:hover .para-btns{opacity:1;}
  .para-btns{display:flex;gap:4px;margin-top:4px;opacity:0;transition:opacity 0.15s;}
  .para-tts,.para-llm{font-size:0.75rem;padding:3px 8px;min-height:30px;}
  .ai-result{background:#f0f4ff;border-left:3px solid #6ea8fe;
    padding:8px 12px;border-radius:4px;font-size:0.88rem;line-height:1.65;
    font-family:ui-sans-serif,system-ui,sans-serif;}

  /* â”€â”€ AI panels â”€â”€ */
  .ai-panels{margin:1em 0 1.5em;display:flex;flex-direction:column;gap:6px;}
  details.ai{border:1px solid #d5d0c8;border-radius:8px;background:#f5f3ef;
    font-family:ui-sans-serif,system-ui,sans-serif;overflow:hidden;}
  details.ai summary{cursor:pointer;padding:0 14px;min-height:44px;
    display:flex;align-items:center;gap:8px;user-select:none;}
  details.ai summary::before{content:'â–¸';font-size:0.7rem;color:#9a8f7a;flex:0 0 auto;}
  details.ai[open] summary::before{content:'â–¾';}
  .ai-label{font-size:0.72rem;font-weight:700;letter-spacing:0.05em;
    text-transform:uppercase;color:#6b6355;}
  details.ai .ai-body{padding:10px 14px 12px;font-size:0.88rem;
    line-height:1.65;color:#2a2520;border-top:1px solid #d5d0c8;}
  .llm-btn{font-size:0.82rem;margin:4px 0 12px;}
  .ai-slot{margin-bottom:1rem;}

  /* â”€â”€ Mobile â”€â”€ */
  @media(max-width:768px){
    #menu-btn{display:flex;align-items:center;justify-content:center;}
    #sidebar{position:fixed;top:0;left:0;height:100%;z-index:100;
      transform:translateX(-100%);transition:transform 0.25s;width:280px;}
    #sidebar.open{transform:translateX(0);box-shadow:4px 0 20px rgba(0,0,0,0.2);}
    #chapter-content{padding:1.2rem 1rem;}
    #settings-panel{width:calc(100vw - 24px);right:12px;}
    .para-btns{opacity:1;}
  }

  /* â”€â”€ Dark mode â”€â”€ */
  @media(prefers-color-scheme:dark){
    body{background:#141414;color:#e0ddd8;}
    #topbar,#toc-head,#ch-nav,#sidebar{background:#1a1a1a;border-color:#2a2a2a;}
    #toc-list a{color:#ccc;border-color:#222;}
    #toc-list a:hover,#toc-list a.active{background:#252520;color:#fff;}
    button{background:#222;color:#ddd;border-color:#333;}
    button:hover:not(:disabled){background:#2a2a2a;}
    input,select{background:#1e1e1e;color:#ddd;border-color:#333;}
    h2{border-color:#333;}
    pre,th{background:#1e1e1e;}
    blockquote{color:#aaa;border-color:#444;}
    td,th{border-color:#333;}
    mark{background:#6b5a00;color:#fff0c0;}
    #settings-panel{background:#1e1e1e;border-color:#333;color:#ddd;}
    details.ai{background:#1c1a17;border-color:#3a342c;}
    .ai-label{color:#9a8f7a;}
    details.ai .ai-body{color:#ccc8c0;border-color:#3a342c;}
    .ai-result{background:#162030;border-color:#4a7aaf;}
    .cfg-row label{color:#999;}
    #drop-screen p{color:#888;}
    #chapter-content{background:#141414;}
  }
`

interface ExportChapter {
  title: string
  variants: { label: string; text: string }[]
  sections: {
    title: string
    variants: { label: string; text: string }[]
    paras: { text: string; html?: string; variants: { label: string; text: string }[] }[]
  }[]
}

export function exportHtml(
  book: Book,
  allVariants: Record<string, Variant[]> = {},
  allHighlights: Record<string, Highlight[]> = {},
): string {
  // Build chapters data structure for the embedded app
  const chapters: ExportChapter[] = []

  const toVariantList = (vs: Variant[]) =>
    (vs ?? [])
      .filter((v) => !v.pending && !v.error && v.text.trim())
      .map((v) => ({ label: variantLabel(v.kind), text: v.text }))

  const walkChapter = (nodeId: string): ExportChapter | null => {
    const node = book.nodes[nodeId]
    if (!node || node.kind !== 'chapter') return null
    const ch: ExportChapter = {
      title: node.title,
      variants: toVariantList(allVariants[node.id] ?? []),
      sections: [],
    }
    const walkSection = (secId: string) => {
      const sec = book.nodes[secId]
      if (!sec) return
      if (sec.kind === 'section') {
        const s = {
          title: sec.title,
          variants: toVariantList(allVariants[sec.id] ?? []),
          paras: [] as ExportChapter['sections'][0]['paras'],
        }
        sec.children.forEach((cid) => {
          const c = book.nodes[cid]
          if (c.kind === 'leaf' && c.leafKind !== 'figure') {
            const nh = allHighlights[cid] ?? []
            s.paras.push({
              text: c.text ?? '',
              html: c.html ? renderHighlightsInText(c.html, nh) : undefined,
              variants: toVariantList(allVariants[cid] ?? []),
            })
          } else if (c.kind === 'section') {
            walkSection(cid)
          }
        })
        ch.sections.push(s)
      } else if (sec.kind === 'leaf' && sec.leafKind !== 'figure') {
        const nh = allHighlights[secId] ?? []
        ch.sections.push({
          title: '',
          variants: toVariantList(allVariants[secId] ?? []),
          paras: [{
            text: sec.text ?? '',
            html: sec.html ? renderHighlightsInText(sec.html, nh) : undefined,
            variants: toVariantList(allVariants[secId] ?? []),
          }],
        })
      }
    }
    node.children.forEach(walkSection)
    return ch
  }

  book.nodes[book.rootId].children.forEach((id) => {
    const ch = walkChapter(id)
    if (ch) chapters.push(ch)
  })

  const embeddedData = JSON.stringify({ meta: book.meta, chapters })

  return [
    `<!DOCTYPE html>`,
    `<html lang="${esc(book.meta.language || 'en')}">`,
    `<head>`,
    `<meta charset="utf-8">`,
    `<meta name="viewport" content="width=device-width,initial-scale=1">`,
    `<meta name="theme-color" content="#fafaf8" media="(prefers-color-scheme:light)">`,
    `<meta name="theme-color" content="#141414" media="(prefers-color-scheme:dark)">`,
    `<title>${esc(book.meta.title)}</title>`,
    `<style>${APP_CSS}</style>`,
    `</head>`,
    `<body>`,
    `<div id="topbar">`,
    `  <button id="menu-btn" class="topbar-btn" title="Contents">&#9776;</button>`,
    `  <span id="book-title">${esc(book.meta.title)}</span>`,
    `  <span id="book-author">${esc(book.meta.creator)}</span>`,
    `  <button id="open-btn" class="topbar-btn" title="Open another EPUB">&#128218; Open</button>`,
    `  <button id="cfg-btn" class="topbar-btn" title="Settings">&#9881;</button>`,
    `</div>`,
    `<input id="file-in" type="file" accept=".epub" hidden>`,
    `<div id="settings-panel" hidden></div>`,
    `<div id="drop-screen">`,
    `  <h1>BookJelly</h1>`,
    `  <p>Drop an .epub file here, or</p>`,
    `  <button id="open-btn2" onclick="document.getElementById('file-in').click()">Choose file&hellip;</button>`,
    `</div>`,
    `<div id="reader">`,
    `  <aside id="sidebar">`,
    `    <div id="toc-head">Contents</div>`,
    `    <ul id="toc-list"></ul>`,
    `  </aside>`,
    `  <div id="main-area">`,
    `    <div id="chapter-content"></div>`,
    `    <nav id="ch-nav"></nav>`,
    `  </div>`,
    `</div>`,
    `<script type="application/json" id="book-data">${embeddedData.replace(/<\//g, '<\\/')}</script>`,
    `<script>${EMBEDDED_SCRIPT}</script>`,
    `</body>`,
    `</html>`,
  ].join('\n')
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
