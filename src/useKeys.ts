import { useEffect } from 'react'
import { useStore } from './store'
import { VARIANT_BUTTONS } from './llm/prompts'
import { speak, stopSpeaking } from './tts'
import {
  jumpToLevel,
  stepBestAvailable,
  stepForceSameLevel,
  stepInForce,
  stepOut,
} from './nav'

/**
 * The node we left when pressing alt+left. Alt+right will return here if it is
 * still a direct child of the current focus. Reset whenever a different navigation
 * fires so a stale pointer does not teleport the user unexpectedly.
 */
let navBack: string | null = null

export function useKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const st = useStore.getState()
      const { book, focus, expanded } = st

      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return

      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault()
        st.setSettingsOpen(true)
        return
      }

      // Context menu open: 1–7 trigger variant actions, Escape closes.
      if (st.contextMenu) {
        if (e.key === 'Escape') {
          e.preventDefault()
          st.setContextMenu(null)
          return
        }
        const idx = parseInt(e.key) - 1
        if (idx >= 0 && idx < VARIANT_BUTTONS.length && !e.altKey && !e.ctrlKey && !e.metaKey) {
          e.preventDefault()
          const { contextMenu } = st
          if (!book) return
          const node = book.nodes[contextMenu.nodeId]
          const faces = st.variants[contextMenu.nodeId] ?? []
          const isLeaf = node.kind === 'leaf'
          const b = VARIANT_BUTTONS[idx]
          const raw = faces.findIndex((f) => f.kind === b.kind)
          const i = isLeaf ? raw + 1 : raw
          const has = faces.some((f) => f.kind === b.kind)
          if (b.kind === 'note') {
            if (raw === -1) st.setNote(contextMenu.nodeId, '')
            else st.setFace(contextMenu.nodeId, i)
          } else if (has && b.kind !== 'regen') {
            st.setFace(contextMenu.nodeId, i)
          } else {
            void st.requestVariant(contextMenu.nodeId, b.kind)
          }
          st.setContextMenu(null)
          return
        }
        return
      }

      // Space — stop TTS
      if (e.key === ' ') {
        if (st.speaking) {
          e.preventDefault()
          stopSpeaking()
          st.setSpeaking(null)
        }
        return
      }

      if (!book || !focus) return

      const force = (e.ctrlKey || e.metaKey) && e.shiftKey
      const alt = e.altKey
      const plain = !alt && !e.ctrlKey && !e.metaKey

      if (/^[0-9]$/.test(e.key) && !alt) {
        e.preventDefault()
        navBack = null
        st.applyNav(jumpToLevel(book, focus, Number(e.key), expanded, force))
        return
      }

      switch (e.key) {
        case 'ArrowDown':
          if (force) {
            e.preventDefault()
            navBack = null
            st.applyNav(stepForceSameLevel(book, focus, 1, expanded))
          } else if (plain || alt) {
            e.preventDefault()
            navBack = null
            const downResult = stepBestAvailable(book, focus, 1, expanded)
            st.applyNav(downResult)
            if (downResult.focus && st.settings.paraNavMode === 'tts') {
              const node = book.nodes[downResult.focus]
              if (node?.kind === 'leaf' && node.text?.trim()) {
                stopSpeaking()
                st.setSpeaking(downResult.focus)
                const targetId = downResult.focus
                void speak(node.text, st.settings.tts)
                  .catch((e: unknown) => console.error('TTS', e))
                  .finally(() => { if (useStore.getState().speaking === targetId) st.setSpeaking(null) })
              }
            }
          }
          return
        case 'ArrowUp':
          if (force) {
            e.preventDefault()
            navBack = null
            st.applyNav(stepForceSameLevel(book, focus, -1, expanded))
          } else if (plain || alt) {
            e.preventDefault()
            navBack = null
            const upResult = stepBestAvailable(book, focus, -1, expanded)
            st.applyNav(upResult)
            if (upResult.focus && st.settings.paraNavMode === 'tts') {
              const node = book.nodes[upResult.focus]
              if (node?.kind === 'leaf' && node.text?.trim()) {
                stopSpeaking()
                st.setSpeaking(upResult.focus)
                const targetId = upResult.focus
                void speak(node.text, st.settings.tts)
                  .catch((e: unknown) => console.error('TTS', e))
                  .finally(() => { if (useStore.getState().speaking === targetId) st.setSpeaking(null) })
              }
            }
          }
          return
        case 'ArrowRight':
          if (force) {
            e.preventDefault()
            navBack = null
            st.applyNav(stepInForce(book, focus, expanded))
          } else if (plain || alt) {
            e.preventDefault()
            if (navBack !== null && book.nodes[navBack]?.parent === focus) {
              st.setFocus(navBack)
              navBack = null
            } else {
              navBack = null
              st.applyNav(stepInForce(book, focus, expanded))
            }
          }
          return
        case 'ArrowLeft':
          if (force) {
            e.preventDefault()
            navBack = null
            st.collapseAllBelow(focus)
            st.applyNav(stepOut(book, focus))
          } else if (plain || alt) {
            e.preventDefault()
            navBack = focus
            st.applyNav(stepOut(book, focus))
          }
          return
        case 'PageDown':
        case 'PageUp': {
          e.preventDefault()
          if (alt) {
            // Alt+PgUp/Down: navigate cards up/down in the list
            navBack = null
            st.applyNav(stepBestAvailable(book, focus, e.key === 'PageDown' ? 1 : -1, expanded))
          } else {
            // PgUp/Down: scroll within the focused card body
            const card = document.querySelector('.card.focused')
            const body = card?.querySelector('.card-body') as HTMLElement | null
            if (body) {
              body.scrollBy({ top: e.key === 'PageDown' ? body.clientHeight * 0.85 : -body.clientHeight * 0.85, behavior: 'smooth' })
            }
          }
          return
        }
        case '[':
          e.preventDefault()
          st.cycleFace(focus, -1)
          return
        case ']':
          e.preventDefault()
          st.cycleFace(focus, 1)
          return
        case 'c':
          e.preventDefault()
          st.collapseAllBelow(focus)
          return
        case 'f':
          e.preventDefault()
          st.toggleFavorite(focus)
          return
        case 'Enter':
          e.preventDefault()
          if (book.nodes[focus]?.kind === 'leaf') {
            st.toggleRead(focus)
          } else {
            st.toggleExpand(focus)
          }
          return
        case '?':
          e.preventDefault()
          st.setSettingsOpen(true)
          return
        case 'Escape':
          return
      }
    }

    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
