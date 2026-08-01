import { create } from 'zustand'
import type {
  Book,
  NodeUiState,
  ParaType,
  ProviderId,
  Settings,
  Variant,
  VariantKind,
} from './types'
import { PROVIDERS, streamCompletion } from './llm/providers'
import {
  SUMMARY_SYSTEM,
  sectionWithTypesPrompt,
  summaryPrompt,
  variantPrompt,
} from './llm/prompts'
import { collectText } from './epub/parse'
import * as db from './db'
import { collapseBelow, descendantIds } from './nav'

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
  /** Which flip-card face each node is showing, by index into its variant list. */
  face: Record<string, number>

  variants: Record<string, Variant[]>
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

  setFocus: (id: string) => void
  toggleExpand: (id: string) => void
  expandNode: (id: string) => void
  applyNav: (r: { focus?: string; expanded?: Set<string> }) => void
  collapseAllBelow: (id: string) => void
  expandAllTo: (level: number) => void

  toggleFavorite: (id: string) => void
  setPos: (id: string, pos: { x: number; y: number } | undefined) => void
  resetPositions: () => void

  setFace: (id: string, i: number) => void
  cycleFace: (id: string, dir: 1 | -1) => void
  setNote: (id: string, text: string) => void

  ensureSummary: (id: string) => Promise<void>
  classifySection: (id: string) => Promise<void>
  requestVariant: (id: string, kind: VariantKind) => Promise<void>
  pregenChapters: () => Promise<void>

  updateSettings: (patch: Partial<Settings>) => void
  updateProvider: (id: ProviderId, patch: Partial<Settings['providers'][ProviderId]>) => void
  setSettingsOpen: (b: boolean) => void
}

let saveTimer: number | undefined

export const useStore = create<State>((set, get) => {
  /** Debounced write-through of everything generated or authored for the open book. */
  const persist = () => {
    const { book, variants, ui, paraTypes, classified } = get()
    if (!book) return
    clearTimeout(saveTimer)
    saveTimer = window.setTimeout(() => {
      void db.saveCache(book.id, {
        variants,
        ui,
        paraTypes,
        classified: [...classified],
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
    face: {},
    variants: {},
    ui: {},
    paraTypes: {},
    classified: new Set<string>(),
    settings: db.loadSettings() ?? defaultSettings(),
    settingsOpen: false,
    pregen: { running: false, done: 0, total: 0, label: '' },

    async openBook(book) {
      const cache = await db.loadCache(book.id)
      set({
        book,
        error: null,
        loading: null,
        variants: cache.variants,
        ui: cache.ui,
        paraTypes: cache.paraTypes as Record<string, ParaType>,
        classified: new Set(cache.classified),
        // The root is open from the start; chapters are the first thing you see.
        expanded: new Set([book.rootId]),
        focus: book.rootId,
        face: {},
      })
      await db.saveBook(book)
    },

    closeBook() {
      set({ book: null, focus: null, expanded: new Set(), variants: {}, ui: {}, face: {} })
    },

    setLoading: (loading) => set({ loading }),
    setError: (error) => set({ error }),

    setFocus(id) {
      set({ focus: id })
      void get().ensureSummary(id)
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
        // Opening a section is what pays for its summary + paragraph roles.
        for (const c of book.nodes[id].children) void get().ensureSummary(c)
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
      // Leaves carry an implicit face 0 holding their verbatim text.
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

    /** Containers need a summary before they can be read; leaves already have their text. */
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

    /**
     * One request produces a section's summary and the rhetorical role of each of its
     * paragraphs, so drilling into a section never costs a per-paragraph call.
     */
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

      // The model was asked for JSON; if it drifts, keep the prose and skip the roles.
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

      // Variants operate on the summary for containers, on the verbatim text for leaves.
      const base =
        node.kind === 'leaf'
          ? (node.text ?? '')
          : kind === 'regen'
            ? collectText(book, id)
            : (variants[id]?.find((v) => v.kind === 'summary')?.text ?? collectText(book, id))
      if (!base.trim()) return

      if (kind === 'regen') {
        // Regen replaces the summary face itself rather than adding another one.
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

    /** Pre-generate every chapter summary in one pass, skipping any already cached. */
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
