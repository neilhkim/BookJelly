# BookJelly

Turn an EPUB into a click-through hierarchy of cards — chapter → section → subsection → raw
paragraph — where every level above the raw text is an LLM summary.

## Run

```bash
npm install && npm run dev
```

Then open the printed URL, drop in an `.epub`, and set an API key under **Settings** (`Ctrl+,`).

## How it works

**Structure.** The hierarchy is derived from heading depth *inside* each spine document, not
from a fixed template — the shallowest heading in a file titles the chapter, deeper ones nest
as sections and subsections. Books with Parts, and books that are a flat run of chapters, both
land in the same tree. Non-prose content (code blocks, figures, tables, lists, quotes) becomes
its own verbatim leaf and is never summarized or role-tagged.

**Levels.** Root = 1, chapter = 2, section = 3, subsection = 4, and raw content is always 0.
The digit hotkeys bind to these numbers.

**Cost.** Only chapter summaries are pre-generated, in one top-down pass over the book. Section
summaries are generated when you open a section — and that same request also classifies the
section's paragraphs as `core` / `support` / `transition`, so paragraph roles are free. Every
other card face is on demand. Nothing is generated twice: results are cached in IndexedDB per
book and survive reloads.

There is deliberately no book-level summary — one would cost a pass over the whole text to say
less than the back cover does.

**Cards.** Each card's header options add a *face* to that card: Regen, ELI5, EN↔KO, Bullets,
Words, E.g., and Note (your own, editable). Faces flip in place with `[` / `]` — they never
expand the tree. Leaf cards keep their verbatim text as face 0.

**Views.** `Columns` is a Miller-column canvas, one column per open level. `Mindmap` is a
free-form canvas with curved connectors where cards can be dragged anywhere; **Reset layout**
snaps them back to auto-layout. Favorites (★) and card positions persist per book.

## Keys

| Key | Action |
| --- | --- |
| `1`…`9` | Jump to that level. Upward always works; downward only if already open. |
| `0` | Jump to raw content. |
| `Ctrl+Shift+`digit | Force the tree open and jump there. |
| `Alt+↑` / `Alt+↓` | Previous / next card at this level — best already-visible target. |
| `Ctrl+Shift+↑` / `↓` | Force open and go to the next card at this exact level. |
| `Alt+→` / `Alt+←` | Into first child (only if open) / out to parent. |
| `Ctrl+Shift+→` | Open one level to the right and go in. |
| `Ctrl+Shift+←` | Collapse this card and go to its parent. |
| `Enter` | Open / close this card. |
| `c` | Collapse everything below this card. |
| `f` | Favorite. |
| `[` / `]` | Flip through this card's faces. |
| `v` | Switch Columns ⇄ Mindmap. |
| `Ctrl+,` | Settings. |

`Alt+↓` with no open same-level card ahead falls through to the nearest available level rather
than refusing to move; `Ctrl+Shift+↓` opens whatever it needs to in order to land on the exact
level.

## Providers

Anthropic, OpenAI, Gemini, DeepSeek, or any OpenAI-compatible endpoint via **Custom** + base URL.
All calls stream. The key is kept in `localStorage` in plain text and sent from the page straight
to the provider — fine on a machine you control, not on a shared one.
