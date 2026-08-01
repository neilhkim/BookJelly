import type { VariantKind } from '../types'

export const SUMMARY_SYSTEM =
  'You summarize book content for a reader who is drilling down through a hierarchy, ' +
  'from chapter level to individual paragraphs. Summarize ONLY what the supplied text ' +
  'actually says — never add outside knowledge, never speculate about what the rest of ' +
  'the book covers. Write plain prose with no preamble, no "This chapter…" throat-clearing, ' +
  'and no markdown headings. Be concrete: name the specific commands, terms, and ideas the ' +
  'text introduces rather than describing them abstractly.'

export function summaryPrompt(kind: 'chapter' | 'section', title: string, text: string) {
  const budget = kind === 'chapter' ? '150–220 words' : '70–120 words'
  return (
    `Summarize the following ${kind}, titled "${title}", in ${budget}.\n\n` +
    `--- BEGIN ${kind.toUpperCase()} ---\n${text}\n--- END ${kind.toUpperCase()} ---`
  )
}

/**
 * Section summaries double as the paragraph classifier: one call yields both the prose
 * summary and a rhetorical role for each paragraph, so expanding a section costs one request.
 */
export function sectionWithTypesPrompt(title: string, text: string, paragraphs: string[]) {
  return (
    `Summarize the section titled "${title}" in 70–120 words, then classify each of its ` +
    `paragraphs.\n\nRoles:\n` +
    `- core: carries a main idea or the key instruction of the section\n` +
    `- support: evidence, example, elaboration, or caveat for a core idea\n` +
    `- transition: sets up, links, or wraps — little standalone content\n\n` +
    `Respond with JSON only, no code fence:\n` +
    `{"summary": "...", "types": ["core", "support", ...]}\n` +
    `The "types" array must have exactly ${paragraphs.length} entries, in order.\n\n` +
    `--- BEGIN SECTION ---\n${text}\n--- END SECTION ---\n\n` +
    `Paragraphs to classify, in order:\n` +
    paragraphs.map((p, i) => `[${i}] ${p.slice(0, 500)}`).join('\n')
  )
}

export const VARIANT_LABELS: Record<VariantKind, string> = {
  summary: 'Summary',
  regen: 'Summary',
  eli5: 'ELI5',
  translate: 'EN↔KO',
  bullets: 'Bullets',
  words: 'Words',
  examples: 'E.g.',
  note: 'Note',
}

export const VARIANT_BUTTONS: { kind: VariantKind; label: string; title: string; quick: string }[] = [
  { kind: 'regen', label: 'Summarize', title: 'Generate a fresh summary', quick: 'S' },
  { kind: 'eli5', label: 'ELI5', title: 'Explain like I am five', quick: '5' },
  { kind: 'translate', label: 'EN↔KO', title: 'Translate between English and Korean', quick: 'T' },
  { kind: 'bullets', label: 'Bullets', title: 'Rewrite as bullet points', quick: 'B' },
  { kind: 'words', label: 'Words', title: 'List and explain the difficult words', quick: 'W' },
  { kind: 'examples', label: 'E.g.', title: 'Give concrete examples', quick: 'E' },
  { kind: 'note', label: 'Note', title: 'Your own note on this card', quick: 'N' },
]

/**
 * Variant cards operate on the base content — the summary for containers, the verbatim
 * text for leaves — except `regen`, which goes back to the full source.
 */
export function variantPrompt(
  kind: Exclude<VariantKind, 'summary' | 'note'>,
  base: string,
  translateTo: string,
): string {
  switch (kind) {
    case 'regen':
      return `Write a fresh summary of the following, taking a different angle from a standard recap — lead with what is most useful to remember.\n\n${base}`
    case 'eli5':
      return `Re-explain the following as if to a curious five-year-old. Short sentences, everyday comparisons, no jargon. Keep it under 150 words.\n\n${base}`
    case 'translate':
      return (
        `Translate the following. If it is in English, translate it into ${translateTo}. ` +
        `If it is in ${translateTo}, translate it into English. Preserve technical terms and ` +
        `command names verbatim. Output only the translation.\n\n${base}`
      )
    case 'bullets':
      return `Rewrite the following as 3–7 tight bullet points, one idea each, starting with "- ". No intro line.\n\n${base}`
    case 'words':
      return (
        `List the words and technical terms in the following that a non-expert would stumble on. ` +
        `Format each as "- **term** — plain-language meaning in this context". ` +
        `If nothing is genuinely difficult, say so in one line.\n\n${base}`
      )
    case 'examples':
      return `Give 2–3 concrete, specific examples that illustrate the following. Ground them in the same subject matter. Format each as "- ".\n\n${base}`
  }
}
