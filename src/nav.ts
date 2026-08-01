import type { Book, BookNode } from './types'

export function ancestors(book: Book, id: string): BookNode[] {
  const out: BookNode[] = []
  let cur = book.nodes[id]?.parent
  while (cur) {
    out.push(book.nodes[cur])
    cur = book.nodes[cur].parent
  }
  return out
}

export function isVisible(book: Book, id: string, expanded: Set<string>): boolean {
  return ancestors(book, id).every((a) => expanded.has(a.id))
}

/** Every node whose ancestors are all expanded, in document order. */
export function visibleOrder(book: Book, expanded: Set<string>): string[] {
  return book.order.filter((id) => isVisible(book, id, expanded))
}

export function descendantIds(book: Book, id: string): string[] {
  const out: string[] = []
  const walk = (nid: string) => {
    for (const c of book.nodes[nid].children) {
      out.push(c)
      walk(c)
    }
  }
  walk(id)
  return out
}

/** Expanding a node requires every ancestor to be open too. */
export function expandPathTo(book: Book, id: string, expanded: Set<string>): Set<string> {
  const next = new Set(expanded)
  for (const a of ancestors(book, id)) next.add(a.id)
  return next
}

export interface NavResult {
  focus?: string
  expanded?: Set<string>
}

/**
 * Digit hotkeys. Moving to a shallower level always works — ancestors are open by
 * definition. Moving deeper only works if the target is already visible, unless `force`,
 * which opens the path on the way.
 */
export function jumpToLevel(
  book: Book,
  focusId: string,
  target: number,
  expanded: Set<string>,
  force: boolean,
): NavResult {
  const node = book.nodes[focusId]
  if (!node) return {}
  if (node.level === target) return {}

  // Upward: the nearest ancestor sitting at the target level.
  const up = ancestors(book, focusId).find((a) => a.level === target)
  if (up) return { focus: up.id }

  // Downward: first descendant at the target level, in document order.
  const inside = descendantIds(book, focusId).find((id) => book.nodes[id].level === target)
  if (!inside) return {}
  if (isVisible(book, inside, expanded)) return { focus: inside }
  if (!force) return {} // "it wouldn't budge"
  return { focus: inside, expanded: expandPathTo(book, inside, expanded) }
}

/**
 * alt+Up/Down — best available. Prefers the next visible node at the same level; if the
 * tree has none open in that direction, falls back to the nearest level available.
 */
export function stepBestAvailable(
  book: Book,
  focusId: string,
  dir: 1 | -1,
  expanded: Set<string>,
): NavResult {
  const vis = visibleOrder(book, expanded)
  const i = vis.indexOf(focusId)
  if (i === -1) return {}
  const level = book.nodes[focusId].level
  const rest = dir === 1 ? vis.slice(i + 1) : vis.slice(0, i).reverse()
  if (!rest.length) return {}

  const same = rest.find((id) => book.nodes[id].level === level)
  if (same) return { focus: same }

  let best = rest[0]
  let bestDist = Math.abs(book.nodes[best].level - level)
  for (const id of rest) {
    const d = Math.abs(book.nodes[id].level - level)
    if (d < bestDist) {
      best = id
      bestDist = d
    }
  }
  return { focus: best }
}

/** ctrl+shift+Up/Down — go to the next node at this exact level, opening the tree for it. */
export function stepForceSameLevel(
  book: Book,
  focusId: string,
  dir: 1 | -1,
  expanded: Set<string>,
): NavResult {
  const level = book.nodes[focusId].level
  const i = book.order.indexOf(focusId)
  const rest = dir === 1 ? book.order.slice(i + 1) : book.order.slice(0, i).reverse()
  const target = rest.find((id) => book.nodes[id].level === level)
  if (!target) return {}
  return { focus: target, expanded: expandPathTo(book, target, expanded) }
}

/** alt+Right — into the first child, but only if this node is already open. */
export function stepIn(book: Book, focusId: string, expanded: Set<string>): NavResult {
  const node = book.nodes[focusId]
  if (!node?.children.length) return {}
  if (!expanded.has(focusId)) return {}
  return { focus: node.children[0] }
}

/** ctrl+shift+Right — open one level to the right and move into it. */
export function stepInForce(book: Book, focusId: string, expanded: Set<string>): NavResult {
  const node = book.nodes[focusId]
  if (!node?.children.length) return {}
  const next = new Set(expanded)
  next.add(focusId)
  return { focus: node.children[0], expanded: next }
}

export function stepOut(book: Book, focusId: string): NavResult {
  const p = book.nodes[focusId]?.parent
  return p ? { focus: p } : {}
}

/** Collapse everything below a node (and the node itself, so nothing under it shows). */
export function collapseBelow(book: Book, id: string, expanded: Set<string>): Set<string> {
  const next = new Set(expanded)
  next.delete(id)
  for (const d of descendantIds(book, id)) next.delete(d)
  return next
}
