export type NodeKind = 'root' | 'chapter' | 'section' | 'leaf'

/** Kinds of raw, verbatim leaf content. Only `para` is ever type-classified. */
export type LeafKind = 'para' | 'code' | 'list' | 'quote' | 'table' | 'figure'

/** LLM-assigned rhetorical role of a paragraph within its section. */
export type ParaType = 'core' | 'support' | 'transition'

export interface BookNode {
  id: string
  kind: NodeKind
  leafKind?: LeafKind
  /** Hotkey level. root=1, chapter=2, section=3, subsection=4… and leaves are always 0. */
  level: number
  /** True tree depth from the root, used for traversal. root=0. */
  depth: number
  title: string
  /** Verbatim text of a leaf (also used as the summarization source for containers). */
  text?: string
  /** Verbatim HTML for leaves whose structure matters (code, lists, tables, quotes). */
  html?: string
  /** Blob URL for figure leaves. */
  src?: string
  alt?: string
  paraType?: ParaType
  parent: string | null
  children: string[]
}

export interface BookMeta {
  title: string
  creator: string
  publisher: string
  language: string
  identifier: string
}

export interface Book {
  id: string
  meta: BookMeta
  nodes: Record<string, BookNode>
  rootId: string
  /** Every node id in document order — the canonical traversal sequence. */
  order: string[]
  addedAt: number
}

/** A flip-card face attached to a node. `summary` is face 0; the rest are on demand. */
export type VariantKind =
  | 'summary'
  | 'regen'
  | 'eli5'
  | 'translate'
  | 'bullets'
  | 'words'
  | 'examples'
  | 'note'

export interface Variant {
  kind: VariantKind
  text: string
  /** Set while a response is still streaming in. */
  pending?: boolean
  error?: string
  createdAt: number
}

export type ProviderId = 'anthropic' | 'openai' | 'gemini' | 'deepseek' | 'custom'

export interface ProviderConfig {
  id: ProviderId
  apiKey: string
  model: string
  /** Only meaningful for `custom` (any OpenAI-compatible endpoint). */
  baseUrl?: string
}

export interface Settings {
  provider: ProviderId
  providers: Record<ProviderId, ProviderConfig>
  theme: 'dark' | 'light'
  view: 'miller' | 'mindmap'
  /** Target language for the translate card when the source is not English. */
  translateTo: string
  fontSize: number
}

export interface NodeUiState {
  favorite?: boolean
  pos?: { x: number; y: number }
}

export interface Highlight {
  id: string
  text: string
  createdAt: number
}
