export type NodeKind = 'root' | 'chapter' | 'section' | 'leaf'

export type LeafKind = 'para' | 'code' | 'list' | 'quote' | 'table' | 'figure'

export type ParaType = 'core' | 'support' | 'transition'

export interface BookNode {
  id: string
  kind: NodeKind
  leafKind?: LeafKind
  level: number
  depth: number
  title: string
  text?: string
  html?: string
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
  order: string[]
  addedAt: number
}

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
  pending?: boolean
  error?: string
  createdAt: number
}

export type ProviderId = 'anthropic' | 'openai' | 'gemini' | 'deepseek' | 'custom'

export interface ProviderConfig {
  id: ProviderId
  apiKey: string
  model: string
  baseUrl?: string
}

export type TtsProvider = 'browser' | 'openai' | 'azure' | 'gemini'

export interface TtsConfig {
  provider: TtsProvider
  openaiKey: string
  openaiModel: string
  openaiVoice: string
  azureKey: string
  azureRegion: string
  azureVoice: string
  geminiKey: string
  // 'cloud' = Google Cloud TTS (texttospeech.googleapis.com, Wavenet/Neural2 voices)
  // 'native' = Gemini API TTS (gemini-2.5-flash-preview-tts, Aoede/Kore/Puck voices)
  geminiApi: 'cloud' | 'native'
  geminiVoice: string
  rate: number
}

export interface Settings {
  provider: ProviderId
  providers: Record<ProviderId, ProviderConfig>
  theme: 'dark' | 'light'
  view: 'miller' | 'mindmap'
  translateTo: string
  fontSize: number
  tts: TtsConfig
  paraNavMode: 'focus' | 'tts'
}

export interface NodeUiState {
  favorite?: boolean
  read?: boolean
  pos?: { x: number; y: number }
}

export interface Highlight {
  id: string
  text: string
  createdAt: number
}
