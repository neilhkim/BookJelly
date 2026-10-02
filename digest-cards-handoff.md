# Task: add per-chapter "Digest cards" to BookJelly

You are working in `bookjelly.html`: one file, about 6,900 lines, with inline CSS and JS and no build step. Read this whole brief before touching code. Line numbers below are from 2026-10-02 and will drift, so find code by **function name** first.

## 1. What to build

A **"Digest ch."** button in the chapter's top bar. One click sends the current chapter to the configured LLM in a single request. The result is shown as a set of **digest cards** under the chapter heading. Every card is a drill-down stack. Each layer opens the next, and each step gets closer to the book's own words:

| Layer | Content | Where it comes from |
|---|---|---|
| 1 | Headline + one-line summary (always visible) | LLM |
| 2 | Key points (3–5 bullets) | LLM |
| 3 | Details: fuller explanation, the example, numbers | LLM |
| 4 | Source paragraph(s): the full text of each paragraph the card rests on, each with a jump link | **The page DOM, never the LLM** |
| 5 | Original sentences: the exact sentences each key point rests on | LLM picks them; **the app verifies them against the DOM** |

This is a port of one idea from a Claude Code skill (`~/.claude/skills/digest-cards/`) that builds a static HTML page from a document. Port **only the layered card idea**. Do not port its template, build script, board, quizzes, save button or design system. BookJelly is a live app with its own conventions, so follow those instead.

### Scope for this first version
- One chapter per click. There is no whole-book run, batch, queue or progress UI.
- Cards plus layers only. Quizzes, flashcards, illustrations and a downloadable standalone page are **out of scope**. Design the stored JSON so they can be added later, but do not build them.
- No map-view integration (`renderMap`, `buildMapNodes`) in v1.

## 2. Terminology (important)

"Card" already means two things in this codebase:
- **para-wrap** (`.para-wrap`): one source paragraph unit in the reader. It carries `data-ci` (chapter index), `data-bidx` (block index, counts every block) and, for prose only, `data-pnum` (the reader-facing 1-based paragraph number `#N`).
- **generated card** (`.llm-card`, built by `buildCard`): LLM output with tabs.

The new feature is a third thing. Call it a **digest** in code and CSS (`.digest`, `.digest-card`, `digestChapter()`, etc.). Never use bare "card" for it in identifiers or user-facing strings, so it can't be confused with either of the above.

## 3. Existing code to reuse (read these first)

| What | Where (function / approx line) | How to use it |
|---|---|---|
| LLM call | `llmComplete(system, user)` ~L1929 | Use as is for the request. It handles all 5 providers, keys and Anthropic prompt caching. See §6 for its output-length cap. |
| Model budgets | `MODEL_CAPS`, `modelCaps()`, `activeCaps()`, `srcBudget()` ~L1868–1902 | Decide whether the chapter fits one request. |
| Clip on a paragraph boundary | `clipNumbered(src, budget)` ~L1907 | Same clipping as `smrz ch.`. It returns `{text, clipped, lastPnum, nextPnum}`. |
| Numbered chapter text | `numberedText(proseWraps())` ~L2402 | Produces `[#N] paragraph text` joined by blank lines. This is exactly what the chapter summary sends. |
| Prose paragraphs of the rendered chapter | `proseWraps()` ~L2288 | Generation must go through the **rendered** chapter (see the comment on `chapterParas` ~L4566 for why). |
| Paragraph by number | `wrapByParaNum(n)` ~L2398 | Used for layer 4 and verification. |
| Paragraph text | `blockText(blockOf(wrap))` (~L1627, ~L1632) | The same text extraction `numberedText` uses. Verify against this so offsets agree. |
| Jump to a paragraph | `jumpToParaNum(n)` ~L2416 | Used by layer 4's link. It flashes the target and shows "↩ back". Do not write a new scroller. |
| Chapter top bar | inside `goChapter(i)` ~L4150–4215: `sumBar` with `✦ smrz ch.` and `🎉 Fun!` | Add the new button here, next to `funBtn`. |
| Chapter render | `goChapter(i)` ~L4123 | It rebuilds `#content-inner` each time, so the digest must be rebuilt from storage on every chapter visit (§7). |
| Per-book identity | `bookKey` (set in `initBook` ~L3539) | Use it as part of the storage key. |
| IndexedDB | `idbGet(key)`, `idbSet(key, val)` ~L1311–1328 (store `kv`) | Store digests here, **not** in localStorage. |
| HTML escaping | `escHtml(s)` ~L5579 | Escape every LLM-produced string before it goes into innerHTML, or build nodes with `textContent`. |
| Existing CSS tokens | `--accent`, `--accent-dim`, `--line`, `--faint`, `--text`, `--fav`; see `.card-refs`, `.ref-chip` ~L361–380 and `.sum-bar` ~L625 | Reuse these and match the `.llm-card` look (~L628 onward). |
| Multi-column layout | `body.multi-col #content-inner > *:not(.para-wrap)` ~L244 | Insert the digest as a direct child of `#content-inner` (not inside a para-wrap) so it gets a full-width row automatically. |

**Do not** add the digest as a new entry in `CARD_TASKS` or `CARD_BUTTONS`, and do not render it through `buildCard`. Those are built for free-text tabs with word caps (`generateTask`'s `enforce()` retry), and the digest is structured JSON. **Do not** save it through `saveCardTab` / `getCardStore`. That store lives in the localStorage book blob with a 400-slot cap and evicts entries when the quota runs out (~L1485), and digests are larger and would trigger evictions.

## 4. Data contract (what the LLM returns)

Ask for **JSON only**, in this shape:

```json
{
  "takeaway": "One or two sentences: the chapter's main point.",
  "cards": [
    {
      "title": "Short concept headline",
      "summary": "One line.",
      "points": [
        { "text": "Key point in the model's words.", "quotes": [ { "p": 4, "q": "Exact sentence copied from paragraph #4." } ] }
      ],
      "details": "Fuller explanation, 2-5 sentences, may include the chapter's example.",
      "paras": [4, 5]
    }
  ]
}
```

Rules to put in the system prompt:
- 3–7 cards per chapter, in the chapter's order. Use fewer for short chapters, and a single card when the chapter has fewer than about 4 substantial paragraphs.
- Each `points[].quotes[].q` must be copied **verbatim** from paragraph `#p`, as one full sentence or a contiguous clause. No edits, ellipses, merging or translation. 1–2 quotes per point.
- `paras` lists every `[#N]` the card draws on. Use only numbers that appear in the source.
- Write in the source's language.
- Return only the JSON object: no markdown fences, no prose before or after.

Parsing: strip a leading ```` ```json ```` / trailing ```` ``` ```` if present anyway, then `JSON.parse`. If parsing fails, show an error state with a **Retry** button. Do not try to repair the JSON.

The model does **not** return paragraph text. Layer 4 comes from the DOM, which keeps the output small and makes layer 4 correct by construction.

## 5. Quote verification (the part that matters most)

Layer 5 claims "these are the book's words", so every quote is checked before it is shown:

1. Normalize both strings: curly quotes to straight, en and em dashes to `-`, `…` to `...`, collapse whitespace, trim. Keep case (case-insensitive matching is acceptable as a fallback pass).
2. Look for the normalized quote inside the normalized `blockText(blockOf(wrapByParaNum(p)))`.
3. If it is not there, search all of `proseWraps()`. If it is found elsewhere, fix `p` to the paragraph where it was actually found.
4. If it is still not found, mark the quote **unverified**. Do not show the model's text as a quote. Show a muted note instead ("Couldn't match this to the text, see source paragraph"), and make sure that paragraph appears in layer 4.
5. When it is found, display the **DOM's original substring** (map the match back to the un-normalized text), not the model's string. This way small whitespace or quote-mark differences never reach the reader.

Also drop any `paras` / `p` number that has no matching `wrapByParaNum(n)`.

Keep the verification as one small pure function (e.g. `verifyQuote(q, p) -> {ok, p, text}`) so it can be tested in the console.

## 6. Request size and output length

- Build the source with `numberedText(proseWraps())`, then `clipNumbered(src, srcBudget())`, the same way `generateTask` does.
- If `clip.clipped`: digest what fits, tell the model it is a slice (copy the wording from `generateTask` ~L2486), and show a line in the digest header: "Covers #1–#N of this chapter." **Do not** build a continue-chaining UI in v1.
- **Output cap:** `llmComplete` computes `maxOut = max(900, min(caps.out, user.length/4 + 500))`. Unknown models fall back to `MODEL_CAPS_DEFAULT` (`out: 900`), which is too small for a multi-card JSON reply and gets truncated mid-object. Add an optional third parameter, `llmComplete(system, user, opts)` with `opts.maxOut`, that overrides the computed value (still clamped to `caps.out`). Pass about `caps.out` for digests. Keep the current behaviour for every existing caller.
- A truncated reply shows up as a JSON parse failure. Make the error message say so ("Reply was cut off, try a model with a larger output limit").

## 7. Storage and lifecycle

- Key: `'digest:' + bookKey + ':' + ci` in IndexedDB via `idbSet`.
- Value: `{ v: 1, at: Date.now(), model, srcHash, clip: {clipped, lastPnum}, data: <verified JSON> }`. Store the **already verified** result (corrected `p` values, unverified flags) so rendering never re-runs the LLM.
- `srcHash`: a cheap string hash of the numbered source that was sent. When the chapter is rendered again and the hash differs (another EPUB edition, or a change in `cfg.minParaWords` that shifts `#N`), show the stored digest with a "Text changed since this digest, regenerate?" notice instead of silently showing wrong paragraph links.
- On `goChapter(i)`: after the sum-bar is built, call `idbGet` for this chapter. If a digest exists, render it collapsed (headline row only) and switch the button label to "Digest ✓". This is asynchronous, so guard against the reader having moved to another chapter before the promise resolves (check `chIdx === i`).
- Button behaviour: no digest yet → generate. Digest exists → toggle show/hide. A small "↻" inside the digest header regenerates it and overwrites the old one.

## 8. Rendering

Insert one container right after the `sumBar` (a direct child of `#content-inner`):

```
div.digest
  div.digest-head      takeaway · "N cards" · model name · ↻ regenerate · ✕ hide
  div.digest-card      (one per card)
    h3                 title
    p                  summary                                    ← layer 1
    details.dg-layer[data-depth=1]  summary "Key points"           ← layer 2
      ul > li per point
      details.dg-layer[data-depth=2]  summary "Details"            ← layer 3
        p details
        details.dg-layer[data-depth=3]  summary "Source paragraphs (#4, #5)"   ← layer 4
          blockquote.dg-src per para: full DOM text + a "#4 ↗" chip → jumpToParaNum(4)
          details.dg-layer[data-depth=4]  summary "Original sentences"          ← layer 5
            per point: the point text (muted), then each verified quote as blockquote.dg-quote
            with its own "#p ↗" chip; unverified ones as the muted note from §5
```

- Use native `<details>`/`<summary>`. Don't write custom expand logic.
- In layer 4, optionally wrap each verified quote's span in `<mark>` inside its source paragraph so the reader sees where it sits. This is cheap because you already have the match offset.
- Hovering a `#N ↗` chip can add the existing `para-target` class to that para-wrap. Clicking it must call `jumpToParaNum`.
- CSS: add a `/* ── Digest ── */` block near the `.llm-card` rules (~L628). Use the existing tokens. Indent each `details.dg-layer` with a `border-left: 2px solid var(--accent-dim)`, and use `var(--accent)` for depths 3–4 so depth is visible. Make sure it reads well in both themes and at phone width.
- Clicks inside `.digest` must not trigger the reader's paragraph tap handlers. Check `isTapExempt` (~L3911, it already exempts `.llm-card`) and add `.digest` to it.

## 9. Code style (match the file)

- ES5 style as in the rest of the file: `var`, `function`, `.then()` chains or `async` where nearby code already uses it. No frameworks, no imports, no new CDN scripts.
- Comments explain **why**, in the same voice as the existing block comments. Keep them short.
- Keep the change additive and in a few clearly marked sections: one `// ── Digest ──` JS section (prompt, `verifyQuote`, `digestChapter`, `renderDigest`, storage helpers), placed after the LLM card section; a CSS block; the button wiring in `goChapter`; the `llmComplete` opts parameter; the `isTapExempt` addition.
- Do not refactor unrelated code.

## 10. Test checklist (do these by hand in the browser before saying it works)

1. Open an EPUB, go to a mid-length chapter, click **Digest ch.**. The cards appear, and every layer opens and closes.
2. Every `#N ↗` chip jumps to the right paragraph, and "↩ back" returns.
3. In the console, take one stored quote and confirm `verifyQuote` finds it. Then corrupt it (change one word) and confirm it becomes unverified and is **not** shown as a quote.
4. Go to another chapter and back. The digest reloads from IndexedDB without a new request (check the Network tab).
5. Reload the page and reopen the same book. The digest is still there.
6. Try a very long chapter with a small-budget model (or set `cfg.llmSrcBudget` low in Settings). The "Covers #1–#N" line shows.
7. Change the "minimum words for tools" setting (`cfg.minParaWords`) so paragraph numbering shifts. The "Text changed" notice appears.
8. Test with no API key (a clear error), a non-JSON reply (Retry), and a cut-off reply (the truncation message).
9. Check that multi-column mode lays the digest out as a full-width row.
10. Check phone width, both themes, and that TTS, paragraph tap and the existing `smrz ch.` still work unchanged.
11. Run one chapter on Anthropic and one on an OpenAI-compatible provider.

## 11. When done

Report: what was added (functions and CSS block names), the `llmComplete` signature change, anything from §10 that failed or was skipped, and the exact model(s) tested. Do not commit unless asked.
