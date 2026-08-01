import JSZip from 'jszip'
import type { Book, BookMeta, BookNode, LeafKind } from '../types'

const XML = 'application/xhtml+xml'

function resolve(base: string, rel: string): string {
  if (/^[a-z]+:/i.test(rel)) return rel
  const parts = base.split('/').slice(0, -1)
  for (const seg of rel.split('/')) {
    if (seg === '.' || seg === '') continue
    if (seg === '..') parts.pop()
    else parts.push(seg)
  }
  return parts.join('/')
}

function textOf(el: Element): string {
  return (el.textContent ?? '').replace(/\s+/g, ' ').trim()
}

function wordCount(text: string): number {
  return text ? text.split(/\s+/).filter(Boolean).length : 0
}

/** Classify a block element into a leaf kind, or null if it is not leaf content. */
function leafKindOf(tag: string): LeafKind | null {
  switch (tag) {
    case 'p':
      return 'para'
    case 'pre':
      return 'code'
    case 'ul':
    case 'ol':
    case 'dl':
      return 'list'
    case 'blockquote':
      return 'quote'
    case 'table':
      return 'table'
    case 'figure':
    case 'img':
      return 'figure'
    default:
      return null
  }
}

export async function parseEpub(file: File): Promise<Book> {
  const zip = await JSZip.loadAsync(file)

  const containerXml = await zip.file('META-INF/container.xml')!.async('text')
  const container = new DOMParser().parseFromString(containerXml, 'text/xml')
  const opfPath = container.querySelector('rootfile')!.getAttribute('full-path')!

  const opfXml = await zip.file(opfPath)!.async('text')
  const opf = new DOMParser().parseFromString(opfXml, 'text/xml')

  const metaText = (name: string) =>
    opf.getElementsByTagNameNS('http://purl.org/dc/elements/1.1/', name)[0]?.textContent?.trim() ?? ''

  const meta: BookMeta = {
    title: metaText('title') || file.name.replace(/\.epub$/i, ''),
    creator: metaText('creator'),
    publisher: metaText('publisher'),
    language: metaText('language') || 'en',
    identifier: metaText('identifier'),
  }

  const manifest = new Map<string, { href: string; type: string; props: string }>()
  for (const item of Array.from(opf.querySelectorAll('manifest > item'))) {
    manifest.set(item.getAttribute('id')!, {
      href: resolve(opfPath, item.getAttribute('href')!),
      type: item.getAttribute('media-type') ?? '',
      props: item.getAttribute('properties') ?? '',
    })
  }

  const imageUrls = new Map<string, string>()
  await Promise.all(
    Array.from(manifest.values())
      .filter((m) => m.type.startsWith('image/'))
      .map(async (m) => {
        const f = zip.file(m.href)
        if (!f) return
        imageUrls.set(m.href, URL.createObjectURL(await f.async('blob')))
      }),
  )

  const spine = Array.from(opf.querySelectorAll('spine > itemref'))
    .map((r) => manifest.get(r.getAttribute('idref')!))
    .filter((m): m is NonNullable<typeof m> => !!m && m.type.includes('html'))
    .filter((m) => !m.props.split(/\s+/).includes('nav'))

  const nodes: Record<string, BookNode> = {}
  const order: string[] = []
  let seq = 0
  const newId = (p: string) => `${p}-${seq++}`

  const add = (n: BookNode) => {
    nodes[n.id] = n
    order.push(n.id)
    if (n.parent) nodes[n.parent].children.push(n.id)
    return n
  }

  const rootId = newId('root')
  add({
    id: rootId,
    kind: 'root',
    level: 1,
    depth: 0,
    title: meta.title,
    parent: null,
    children: [],
  })

  for (const doc of spine) {
    const f = zip.file(doc.href)
    if (!f) continue
    const html = new DOMParser().parseFromString(await f.async('text'), XML)
    const body = html.body
    if (!body) continue

    const headings = Array.from(body.querySelectorAll('h1,h2,h3,h4,h5,h6'))
    const baseLevel = headings.length
      ? Math.min(...headings.map((h) => Number(h.tagName[1])))
      : 1

    const chapter = add({
      id: newId('ch'),
      kind: 'chapter',
      level: 2,
      depth: 1,
      title: headings.length ? textOf(headings[0]) : doc.href.split('/').pop()!.replace(/\.x?html$/i, ''),
      parent: rootId,
      children: [],
    })

    const stack: { htmlLevel: number; id: string }[] = [{ htmlLevel: baseLevel, id: chapter.id }]
    const top = () => stack[stack.length - 1]

    const blocks = Array.from(body.children).flatMap(function flatten(el: Element): Element[] {
      const tag = el.tagName.toLowerCase()
      if ((tag === 'div' || tag === 'section' || tag === 'article' || tag === 'main') && el.children.length) {
        return Array.from(el.children).flatMap(flatten)
      }
      return [el]
    })

    // Buffer for merging consecutive short paragraphs into a single card (≤300 words).
    let paraTexts: string[] = []
    let paraParentId = ''
    let paraWords = 0
    let paraDepth = 0

    const flushParas = () => {
      if (!paraTexts.length) return
      const text = paraTexts.join('\n\n')
      add({
        id: newId('leaf'),
        kind: 'leaf',
        leafKind: 'para',
        level: 0,
        depth: paraDepth,
        title: text.slice(0, 80),
        text,
        parent: paraParentId,
        children: [],
      })
      paraTexts = []
      paraParentId = ''
      paraWords = 0
      paraDepth = 0
    }

    let skippedTitle = false
    for (const el of blocks) {
      const tag = el.tagName.toLowerCase()

      if (/^h[1-6]$/.test(tag)) {
        flushParas()
        const hl = Number(tag[1])
        if (hl === baseLevel && !skippedTitle) {
          skippedTitle = true
          continue
        }
        while (stack.length > 1 && top().htmlLevel >= hl) stack.pop()
        const parent = nodes[top().id]
        const section = add({
          id: newId('sec'),
          kind: 'section',
          level: parent.level + 1,
          depth: parent.depth + 1,
          title: textOf(el) || 'Untitled section',
          parent: parent.id,
          children: [],
        })
        stack.push({ htmlLevel: hl, id: section.id })
        continue
      }

      const kind = leafKindOf(tag)
      if (!kind) continue
      const parent = nodes[top().id]

      if (kind === 'figure') {
        flushParas()
        const img = tag === 'img' ? el : el.querySelector('img')
        if (!img) continue
        const src = resolve(doc.href, img.getAttribute('src') ?? '')
        const url = imageUrls.get(src)
        if (!url) continue
        add({
          id: newId('fig'),
          kind: 'leaf',
          leafKind: 'figure',
          level: 0,
          depth: parent.depth + 1,
          title: 'Figure',
          src: url,
          alt: img.getAttribute('alt') ?? '',
          text: textOf(el),
          parent: parent.id,
          children: [],
        })
        continue
      }

      const text = kind === 'code' ? (el.textContent ?? '') : textOf(el)
      if (!text.trim()) continue

      if (kind !== 'para') {
        flushParas()
        add({
          id: newId('leaf'),
          kind: 'leaf',
          leafKind: kind,
          level: 0,
          depth: parent.depth + 1,
          title: kind.toUpperCase(),
          text,
          html: el.outerHTML,
          parent: parent.id,
          children: [],
        })
        continue
      }

      // Para: accumulate until word budget is exhausted or parent changes.
      const wc = wordCount(text)
      if (paraTexts.length > 0 && (paraParentId !== parent.id || paraWords + wc > 300)) {
        flushParas()
      }
      if (!paraParentId) {
        paraParentId = parent.id
        paraDepth = parent.depth + 1
      }
      paraTexts.push(text)
      paraWords += wc
    }

    flushParas()
  }

  return {
    id: `${meta.identifier || meta.title}::${file.size}`,
    meta,
    nodes,
    rootId,
    order,
    addedAt: Date.now(),
  }
}

/** Concatenated verbatim text of every leaf under `id`, for summarization. */
export function collectText(book: Book, id: string, limit = 60_000): string {
  const out: string[] = []
  const walk = (nid: string) => {
    const n = book.nodes[nid]
    if (!n) return
    if (n.kind === 'leaf') {
      if (n.leafKind === 'figure') out.push(`[figure: ${n.alt || n.text || 'image'}]`)
      else if (n.leafKind === 'code') out.push('```\n' + n.text + '\n```')
      else if (n.text) out.push(n.text)
    } else {
      if (n.kind !== 'root') out.push(`\n## ${n.title}\n`)
      n.children.forEach(walk)
    }
  }
  walk(id)
  const joined = out.join('\n\n')
  return joined.length > limit ? joined.slice(0, limit) + '\n\n[…truncated]' : joined
}
