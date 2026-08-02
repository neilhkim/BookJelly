import { get, set, del, keys } from 'idb-keyval'
import type { Book, Highlight, NodeUiState, Settings, Variant } from './types'

export interface BookCache {
  variants: Record<string, Variant[]>
  ui: Record<string, NodeUiState>
  paraTypes: Record<string, string>
  classified: string[]
  highlights: Record<string, Highlight[]>
}

const EMPTY: BookCache = { variants: {}, ui: {}, paraTypes: {}, classified: [], highlights: {} }

const SETTINGS_KEY = 'bj:settings'
const bookKey = (id: string) => `bj:book:${id}`
const cacheKey = (id: string) => `bj:cache:${id}`

/**
 * Blob URLs for figures die with the page, so they are stripped before persisting and the
 * book is re-parsed from the original file when reopened. Everything expensive lives in
 * the cache, which does survive.
 */
export async function saveBook(book: Book) {
  await set(bookKey(book.id), book)
}

export async function loadBook(id: string): Promise<Book | undefined> {
  return get<Book>(bookKey(id))
}

export async function listBooks(): Promise<{ id: string; title: string; addedAt: number }[]> {
  const ks = (await keys()) as string[]
  const out: { id: string; title: string; addedAt: number }[] = []
  for (const k of ks) {
    if (typeof k !== 'string' || !k.startsWith('bj:book:')) continue
    const b = await get<Book>(k)
    if (b) out.push({ id: b.id, title: b.meta.title, addedAt: b.addedAt })
  }
  return out.sort((a, b) => b.addedAt - a.addedAt)
}

export async function deleteBook(id: string) {
  await del(bookKey(id))
  await del(cacheKey(id))
}

export async function loadCache(id: string): Promise<BookCache> {
  return (await get<BookCache>(cacheKey(id))) ?? { ...EMPTY }
}

export async function saveCache(id: string, cache: BookCache) {
  await set(cacheKey(id), cache)
}

export function loadSettings(): Settings | undefined {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    return raw ? (JSON.parse(raw) as Settings) : undefined
  } catch {
    return undefined
  }
}

export function saveSettings(s: Settings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s))
}

const posKey = (bookId: string) => `bj:pos:${bookId}`

export function savePosition(bookId: string, nodeId: string): void {
  localStorage.setItem(posKey(bookId), nodeId)
}

export function loadPosition(bookId: string): string | undefined {
  return localStorage.getItem(posKey(bookId)) ?? undefined
}
