import { useEffect } from 'react'
import { useStore } from './store'
import {
  jumpToLevel,
  stepBestAvailable,
  stepForceSameLevel,
  stepIn,
  stepInForce,
  stepOut,
} from './nav'

/**
 * Global key handling.
 *   digits          jump to that level (0 = raw content); ctrl+shift forces the tree open
 *   alt+arrows      move to the best already-visible target
 *   ctrl+shift+…    the forcible variant: opens whatever it needs to
 *   [ ]             flip through a card's faces
 */
export function useKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const st = useStore.getState()
      const { book, focus, expanded, settings } = st

      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return

      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault()
        st.setSettingsOpen(true)
        return
      }
      if (!book || !focus) return

      const force = (e.ctrlKey || e.metaKey) && e.shiftKey
      const alt = e.altKey

      if (/^[0-9]$/.test(e.key) && !alt) {
        e.preventDefault()
        st.applyNav(jumpToLevel(book, focus, Number(e.key), expanded, force))
        return
      }

      switch (e.key) {
        case 'ArrowDown':
          if (force) {
            e.preventDefault()
            st.applyNav(stepForceSameLevel(book, focus, 1, expanded))
          } else if (alt) {
            e.preventDefault()
            st.applyNav(stepBestAvailable(book, focus, 1, expanded))
          }
          return
        case 'ArrowUp':
          if (force) {
            e.preventDefault()
            st.applyNav(stepForceSameLevel(book, focus, -1, expanded))
          } else if (alt) {
            e.preventDefault()
            st.applyNav(stepBestAvailable(book, focus, -1, expanded))
          }
          return
        case 'ArrowRight':
          if (force) {
            e.preventDefault()
            st.applyNav(stepInForce(book, focus, expanded))
          } else if (alt) {
            e.preventDefault()
            st.applyNav(stepIn(book, focus, expanded))
          }
          return
        case 'ArrowLeft':
          if (force) {
            e.preventDefault()
            st.collapseAllBelow(focus)
            st.applyNav(stepOut(book, focus))
          } else if (alt) {
            e.preventDefault()
            st.applyNav(stepOut(book, focus))
          }
          return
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
          st.toggleExpand(focus)
          return
        case 'v':
          e.preventDefault()
          st.updateSettings({ view: settings.view === 'miller' ? 'mindmap' : 'miller' })
          return
        case '?':
          e.preventDefault()
          st.setSettingsOpen(true)
          return
      }
    }

    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
