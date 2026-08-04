import { create } from 'zustand'
import type {
  Book,
  Highlight,
  NodeUiState,
  ParaType,
  ProviderId,
  Settings,
  Variant,
  VariantKind,
} from './types'
import { stopSpeaking } from './tts'
import { PROVIDERS, streamCompletion } from './llm/providers'
import {
  SUMMARY_SYSTEM,
  sectionWithTypesPrompt,
  summaryPrompt,
  variantPrompt,
} from './llm/prompts'
import { collectText } from './epub/parse'
import * as db from './db'
import { collapseBelow, descendantIds, expandPathTo } from './nav'

function defaultSettings(): Settings {
  const providers = Object.fromEntries(
    (Object.keys(PROVIDERS) as ProviderId[]).map((id) => [
      id,
      { id, apiKey: '', model: PROVIDERS[id].defaultModel, baseUrl: '' },
    ]),
  ) as Settings['providers']
  return {
    provider: 'anthropic',
    providers,
    theme: 'dark',
    view: 'miller',
    translateTo: 'Korean',
    fontSize: 14,
    paraNavMode: 'focus' as const,
    tts: {
      provider: 'browser',
      openaiKey: '', openaiModel: 'tts-1', openaiVoice: 'nova',
      azureKey: '', azureRegion: 'eastus', azureVoice: 'en-US-JennyNeural',
      geminiKey: '', geminiApi: 'cloud' as const, geminiVoice: 'en-US-Wavenet-D',
      rate: 1,
    },
  }
}

export interface PregenState {
  running: boolean
  done: number
  total: number
  label: string
}

interface State {
  book: Book | null
  loading: string | null
  error: string | null

  expanded: Set<string>
  focus: string | null
  contextMenu: { nodeId: string; x: number; y: number } | null
  pinned: Set<string>
  highlights: Record<string, Highlight[]>
  sidebarOpen: boolean
  sidebarTab: 'highlights' | 'notes' | 'favorites'
  /** Which flip-card face each node is showing, by index into its variant list. */
  face: Record<string, number>

  variants: Record<string, Variant[]>
  untilHere: Record<string, { text: string; pending?: boolean; error?: string }>
  fromHere: Record<string, { text: string; pending?: boolean; error?: string }>
  spoke: Set<string>
  ui: Record<string, NodeUiState>
  paraTypes: Record<string, ParaType>
  classified: Set<string>

  settings: Settings
  settingsOpen: boolean
  pregen: PregenState

  openBook: (book: Book) => Promise<void>
  closeBook: () => void
  setLoading: (s: string | null) => void
  setError: (s: string | null) => void

  speaking: string | null
  lastPosition: string | null

  setFocus: (id: string) => void
  setContextMenu: (m: { nodeId: string; x: number; y: number } | null) => void
  setSpeaking: (id: string | null) => void
  returnToLastPosition: () => void
  dismissLastPosition: () => void
  summarizeUntilHere: (leafId: string) => Promise<string>
  summarizeFromHere: (leafId: string) => Promise<string>
  setSpokeAdd: (id: string) => void
  spokeClear: (id: string) => void
  togglePin: (id: string) => void
  addHighlight: (nodeId: string, text: string) => void
  removeHighlight: (nodeId: string, highlightId: string) => void
  setSidebar: (open: boolean, tab?: 'highlights' | 'notes' | 'favorites') => void
  toggleExpand: (id: string) => void
  expandNode: (id: string) => void
  applyNav: (r: { focus?: string; expanded?: Set<string> }) => void
  collapseAllBelow: (id: string) => void
  expandAllTo: (level: number) => void

  toggleFavorite: (id: string) => void
  toggleRead: (id: string) => void
  setPos: (id: string, pos: { x: number; y: number } | undefined) => void
  resetPositions: () => void

  setFace: (id: string, i: number) => void
  cycleFace: (id: string, dir: 1 | -1) => void
  setNote: (id: string, text: string) => void

  ensureSummary: (id: string) => Promise<void>
  classifySection: (id: string) => Promise<void>
  requestVariant: (id: string, kind: VariantKind) => Promise<void>
  pregenChapters: () => Promise<void>
  pregenAll: () => Promise<void>

  updateSettings: (patch: Partial<Settings>) => void
  updateProvider: (id: ProviderId, patch: Partial<Settings['providers'][ProviderId]>) => void
  setSettingsOpen: (b: boolean) => void
}

let saveTimer: number | undefined

export const useStore = create<State>((set, get) => {
  /** Debounced write-through of everything generated or authored for the open book. */
  const persist = () => {
    const { book, variants, ui, paraTypes, classified, highlights } = get()
    if (!book) return
    clearTimeout(saveTimer)
    saveTimer = window.setTimeout(() => {
      void db.saveCache(book.id, {
        variants,
        ui,
        paraTypes,
        classified: [...classified],
        highlights,
      })
    }, 400)
  }

  const cfg = () => {
    const s = get().settings
    return s.providers[s.provider]
  }

  /** Append or replace a face on a node and stream text into it. */
  const runInto = async (
    id: string,
    kind: VariantKind,
    system: string,
    user: string,
    maxTokens: number,
  ) => {
    const put = (v: Variant) =>
      set((st) => {
        const list = [...(st.variants[id] ?? [])]
        const i = list.findIndex((x) => x.kind === kind)
        if (i === -1) list.push(v)
        else list[i] = v
        return { variants: { ...st.variants, [id]: list } }
      })

    put({ kind, text: '', pending: true, createdAt: Date.now() })
    // Land the reader on the face being generated so the stream is visible.
    set((st) => {
      const list = st.variants[id] ?? []
      const i = list.findIndex((x) => x.kind === kind)
      return i === -1 ? {} : { face: { ...st.face, [id]: i } }
    })

    let acc = ''
    try {
      await streamCompletion(cfg(), {
        system,
        user,
        maxTokens,
        onDelta: (chunk) => {
          acc += chunk
          put({ kind, text: acc, pending: true, createdAt: Date.now() })
        },
      })
      put({ kind, text: acc.trim(), createdAt: Date.now() })
    } catch (e) {
      put({ kind, text: acc, error: String((e as Error).message ?? e), createdAt: Date.now() })
    }
    persist()
    return acc
  }

  return {
    book: null,
    loading: null,
    error: null,
    expanded: new Set<string>(),
    focus: null,
    contextMenu: null,
    speaking: null,
    lastPosition: null,
    pinned: new Set<string>(),
    highlights: {},
    sidebarOpen: false,
    sidebarTab: 'highlights' as const,
    face: {},
    variants: {},
    untilHere: {},
    fromHere: {},
    spoke: new Set<string>(),
    ui: {},
    paraTypes: {},
    classified: new Set<string>(),
    settings: db.loadSettings() ?? defaultSettings(),
    settingsOpen: false,
    pregen: { running: false, done: 0, total: 0, label: '' },

    async openBook(book) {
      const cache = await db.loadCache(book.id)
      const savedPos = db.loadPosition(book.id)
      const validPos = savedPos && book.nodes[savedPos] ? savedPos : null
      set({
        book,
        error: null,
        loading: null,
        variants: cache.variants,
        ui: cache.ui,
        paraTypes: cache.paraTypes as Record<string, ParaType>,
        classified: new Set(cache.classified),
        highlights: cache.highlights ?? {},
        expanded: new Set([book.rootId]),
        focus: book.rootId,
        contextMenu: null,
        pinned: new Set<string>(),
        sidebarOpen: false,
        face: {},
        lastPosition: validPos,
      })
      await db.saveBook(book)
    },

    closeBook() {
      set({ book: null, focus: null, expanded: new Set(), variants: {}, untilHere: {}, fromHere: {}, spoke: new Set(), ui: {}, face: {}, contextMenu: null, pinned: new Set(), highlights: {}, sidebarOpen: false, lastPosition: null })
    },

    setLoading: (loading) => set({ loading }),
    setError: (error) => set({ error }),

    setFocus(id) {
      set({ focus: id })
      const { book } = get()
      if (book && book.nodes[id]?.kind === 'leaf') {
        db.savePosition(book.id, id)
      }
    },

    setContextMenu: (contextMenu) => set({ contextMenu }),
    setSpeaking: (speaking) => set({ speaking }),

    returnToLastPosition() {
      const { book, lastPosition, expanded } = get()
      if (!book || !lastPosition || !book.nodes[lastPosition]) return
      const next = expandPathTo(book, lastPosition, expanded)
      set({ expanded: next, focus: lastPosition, lastPosition: null })
    },

    dismissLastPosition() {
      set({ lastPosition: null })
    },

    async summarizeUntilHere(leafId: string) {
      stopSpeaking()
      set({ speaking: null })
      const { book } = get()
      if (!book) return ''
      const leaf = book.nodes[leafId]
      if (!leaf) return ''
      const parentId = leaf.parent
      if (!parentId) return ''
      const parent = book.nodes[parentId]
      if (!parent) return ''

      const chunks: string[] = []
      for (const cid of parent.children) {
        const child = book.nodes[cid]
        if (child.kind === 'leaf') {
          if (child.leafKind === 'figure') chunks.push(`[figure: ${child.alt || child.text || 'image'}]`)
          else if (child.leafKind === 'code') chunks.push('```\n' + child.text + '\n```')
          else if (child.text) chunks.push(child.text)
        }
        if (cid === leafId) break
      }
      const text = chunks.join('\n\n')
      if (!text.trim()) return ''

      const parentKind = parent.kind === 'chapter' ? 'chapter' : 'section'
      const user =
        `Summarize the following excerpt from the ${parentKind} titled "${parent.title}" in 80–150 words. ` +
        `This covers only what has been read so far — end where the excerpt ends.\n\n` +
        `--- BEGIN EXCERPT ---\n${text.slice(0, 8000)}\n--- END EXCERPT ---`

      // Store streaming result in a dedicated untilHere slot keyed by leafId
      const put = (v: { text: string; pending?: boolean; error?: string }) =>
        set((st) => ({ untilHere: { ...st.untilHere, [leafId]: v } }))
      put({ text: '', pending: true })
      let acc = ''
      try {
        await streamCompletion(cfg(), {
          system: SUMMARY_SYSTEM,
          user,
          maxTokens: 500,
          onDelta: (chunk) => { acc += chunk; put({ text: acc, pending: true }) },
        })
        put({ text: acc.trim() })
      } catch (e) {
        put({ text: acc, error: String((e as Error).message ?? e) })
      }
      return acc
    },

    async summarizeFromHere(leafId: string) {
      stopSpeaking()
      set({ speaking: null })
      const { book } = get()
      if (!book) return ''
      const leaf = book.nodes[leafId]
      if (!leaf) return ''
      const parentId = leaf.parent
      if (!parentId) return ''
      const parent = book.nodes[parentId]
      if (!parent) return ''

      const chunks: string[] = []
      let collecting = false
      for (const cid of parent.children) {
        if (cid === leafId) collecting = true
        if (!collecting) continue
        const child = book.nodes[cid]
        if (child.kind === 'leaf') {
          if (child.leafKind === 'figure') chunks.push(`[figure: ${child.alt || child.text || 'image'}]`)
          else if (child.leafKind === 'code') chunks.push('```\n' + child.text + '\n```')
          else if (child.text) chunks.push(child.text)
        }
      }
      const text = chunks.join('\n\n')
      if (!text.trim()) return ''

      const parentKind = parent.kind === 'chapter' ? 'chapter' : 'section'
      const user =
        `Summarize the following excerpt from the ${parentKind} titled "${parent.title}" in 80–150 words. ` +
        `This covers from the current position to the end of the ${parentKind}.\n\n` +
        `--- BEGIN EXCERPT ---\n${text.slice(0, 8000)}\n--- END EXCERPT ---`

      const put = (v: { text: string; pending?: boolean; error?: string }) =>
        set((st) => ({ fromHere: { ...st.fromHere, [leafId]: v } }))
      put({ text: '', pending: true })
      let acc = ''
      try {
        await streamCompletion(cfg(), {
          system: SUMMARY_SYSTEM,
          user,
          maxTokens: 500,
          onDelta: (chunk) => { acc += chunk; put({ text: acc, pending: true }) },
        })
        put({ text: acc.trim() })
      } catch (e) {
        put({ text: acc, error: String((e as Error).message ?? e) })
      }
      return acc
    },

    setSpokeAdd(id: string) {
      set((st) => ({ spoke: new Set([...st.spoke, id]) }))
    },

    spokeClear(id: string) {
      set((st) => {
        const next = new Set(st.spoke)
        next.delete(id)
        return { spoke: next }
      })
    },

    addHighlight(nodeId, text) {
      const id = `h-${Date.now()}-${Math.random().toString(36).slice(2)}`
      const h: Highlight = { id, text, createdAt: Date.now() }
      set((st) => ({ highlights: { ...st.highlights, [nodeId]: [...(st.highlights[nodeId] ?? []), h] } }))
      persist()
    },

    removeHighlight(nodeId, highlightId) {
      set((st) => ({
        highlights: {
          ...st.highlights,
          [nodeId]: (st.highlights[nodeId] ?? []).filter((h) => h.id !== highlightId),
        },
      }))
      persist()
    },

    setSidebar(open, tab) {
      set((st) => ({ sidebarOpen: open, sidebarTab: tab ?? st.sidebarTab }))
    },

    togglePin(id) {
      set((st) => {
        const next = new Set(st.pinned)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return { pinned: next }
      })
    },

    toggleExpand(id) {
      const { expanded, book } = get()
      if (!book) return
      const next = new Set(expanded)
      if (next.has(id)) {
        set({ expanded: collapseBelow(book, id, next) })
      } else {
        next.add(id)
        set({ expanded: next })
      }
    },

    expandNode(id) {
      const next = new Set(get().expanded)
      next.add(id)
      set({ expanded: next })
    },

    applyNav(r) {
      if (r.expanded) set({ expanded: r.expanded })
      if (r.focus) get().setFocus(r.focus)
    },

    collapseAllBelow(id) {
      const { book, expanded } = get()
      if (!book) return
      set({ expanded: collapseBelow(book, id, expanded) })
    },

    expandAllTo(level) {
      const { book } = get()
      if (!book) return
      const next = new Set<string>()
      for (const id of book.order) {
        const n = book.nodes[id]
        if (n.kind !== 'leaf' && n.level < level) next.add(id)
      }
      next.add(book.rootId)
      set({ expanded: next })
    },

    toggleFavorite(id) {
      set((st) => ({
        ui: { ...st.ui, [id]: { ...st.ui[id], favorite: !st.ui[id]?.favorite } },
      }))
      persist()
    },

    toggleRead(id) {
      set((st) => ({
        ui: { ...st.ui, [id]: { ...st.ui[id], read: !st.ui[id]?.read } },
      }))
      persist()
    },

    setPos(id, pos) {
      set((st) => ({ ui: { ...st.ui, [id]: { ...st.ui[id], pos } } }))
      persist()
    },

    resetPositions() {
      set((st) => {
        const ui: Record<string, NodeUiState> = {}
        for (const [k, v] of Object.entries(st.ui)) ui[k] = { ...v, pos: undefined }
        return { ui }
      })
      persist()
    },

    setFace: (id, i) => set((st) => ({ face: { ...st.face, [id]: i } })),

    cycleFace(id, dir) {
      const { book, variants, face } = get()
      const isLeaf = book?.nodes[id]?.kind === 'leaf'
      const count = (variants[id] ?? []).length + (isLeaf ? 1 : 0)
      if (count < 2) return
      const next = ((face[id] ?? 0) + dir + count) % count
      set((st) => ({ face: { ...st.face, [id]: next } }))
    },

    setNote(id, text) {
      set((st) => {
        const list = [...(st.variants[id] ?? [])]
        const i = list.findIndex((x) => x.kind === 'note')
        const v: Variant = { kind: 'note', text, createdAt: Date.now() }
        if (i === -1) list.push(v)
        else list[i] = v
        return { variants: { ...st.variants, [id]: list } }
      })
      persist()
    },

    async ensureSummary(id) {
      const { book, variants } = get()
      if (!book) return
      const node = book.nodes[id]
      if (!node || node.kind === 'leaf' || node.kind === 'root') return
      if (variants[id]?.some((v) => v.kind === 'summary')) return

      if (node.kind === 'section') return get().classifySection(id)

      const text = collectText(book, id)
      if (!text.trim()) return
      await runInto(id, 'summary', SUMMARY_SYSTEM, summaryPrompt('chapter', node.title, text), 700)
    },

    async classifySection(id: string) {
      const { book } = get()
      if (!book) return
      const node = book.nodes[id]
      const paras = node.children
        .map((c) => book.nodes[c])
        .filter((c) => c.leafKind === 'para' && c.text)
      const text = collectText(book, id)
      if (!text.trim()) return

      if (!paras.length) {
        await runInto(id, 'summary', SUMMARY_SYSTEM, summaryPrompt('section', node.title, text), 500)
        return
      }

      const raw = await runInto(
        id,
        'summary',
        SUMMARY_SYSTEM,
        sectionWithTypesPrompt(node.title, text, paras.map((p) => p.text!)),
        900,
      )

      try {
        const json = JSON.parse(raw.replace(/^```(?:json)?|```$/gm, '').trim())
        const types: ParaType[] = json.types ?? []
        set((st) => {
          const pt = { ...st.paraTypes }
          paras.forEach((p, i) => {
            const t = types[i]
            if (t === 'core' || t === 'support' || t === 'transition') pt[p.id] = t
          })
          const list = [...(st.variants[id] ?? [])]
          const si = list.findIndex((v) => v.kind === 'summary')
          if (si !== -1 && typeof json.summary === 'string') {
            list[si] = { ...list[si], text: json.summary.trim() }
          }
          return {
            paraTypes: pt,
            variants: { ...st.variants, [id]: list },
            classified: new Set(st.classified).add(id),
          }
        })
        persist()
      } catch {
        /* non-JSON reply: the summary text still stands on its own */
      }
    },

    async requestVariant(id, kind) {
      if (kind === 'note' || kind === 'summary') return
      const { book, variants, settings } = get()
      if (!book) return
      const node = book.nodes[id]

      const base =
        node.kind === 'leaf'
          ? (node.text ?? '')
          : kind === 'regen'
            ? collectText(book, id)
            : (variants[id]?.find((v) => v.kind === 'summary')?.text ?? collectText(book, id))
      if (!base.trim()) return

      if (kind === 'regen') {
        const src = collectText(book, id)
        const isChapter = node.kind === 'chapter'
        await runInto(
          id,
          'summary',
          SUMMARY_SYSTEM,
          summaryPrompt(isChapter ? 'chapter' : 'section', node.title, src),
          isChapter ? 700 : 500,
        )
        return
      }

      await runInto(id, kind, SUMMARY_SYSTEM, variantPrompt(kind, base, settings.translateTo), 1200)
    },

    async pregenChapters() {
      const { book } = get()
      if (!book) return
      const chapters = book.nodes[book.rootId].children.filter(
        (id) => !get().variants[id]?.some((v) => v.kind === 'summary'),
      )
      if (!chapters.length) return
      set({ pregen: { running: true, done: 0, total: chapters.length, label: '' } })
      for (let i = 0; i < chapters.length; i++) {
        const n = book.nodes[chapters[i]]
        set({ pregen: { running: true, done: i, total: chapters.length, label: n.title } })
        await get().ensureSummary(n.id)
      }
      set({ pregen: { running: false, done: chapters.length, total: chapters.length, label: '' } })
    },

    async pregenAll() {
      const { book } = get()
      if (!book) return
      // All chapters and sections in document order, skipping ones that already have a summary.
      const nodes = book.order
        .map((id) => book.nodes[id])
        .filter((n) => (n.kind === 'chapter' || n.kind === 'section') && !get().variants[n.id]?.some((v) => v.kind === 'summary' || v.kind === 'regen'))
      if (!nodes.length) return
      set({ pregen: { running: true, done: 0, total: nodes.length, label: '' } })
      for (let i = 0; i < nodes.length; i++) {
        const n = nodes[i]
        set({ pregen: { running: true, done: i, total: nodes.length, label: n.title } })
        await get().ensureSummary(n.id)
      }
      set({ pregen: { running: false, done: nodes.length, total: nodes.length, label: '' } })
    },

    updateSettings(patch) {
      const next = { ...get().settings, ...patch }
      set({ settings: next })
      db.saveSettings(next)
    },

    updateProvider(id, patch) {
      const s = get().settings
      const next = {
        ...s,
        providers: { ...s.providers, [id]: { ...s.providers[id], ...patch } },
      }
      set({ settings: next })
      db.saveSettings(next)
    },

    setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  }
})

export { descendantIds }
