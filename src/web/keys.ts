import { useEffect, useRef } from 'react'

// Keyboard shortcuts: single keys that work anywhere on the page, except while typing in a text field.

/** True when a key went to a text field, where it's typing rather than a shortcut. */
export function isTypingIn(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null
  return element?.closest?.('input, textarea, select, [contenteditable="true"]') != null
}

/** While active, calls the action of each key pressed without Cmd, Ctrl or Alt outside a text field. */
export function useKeys(actions: Record<string, () => void>, isActive = true): void {
  const latestActions = useRef(actions)
  latestActions.current = actions
  useEffect(() => {
    if (!isActive) return
    function onKeyDown(event: KeyboardEvent) {
      const action = latestActions.current[event.key]
      const hasModifier = event.metaKey || event.ctrlKey || event.altKey
      if (!action || hasModifier || isTypingIn(event.target)) return
      event.preventDefault()
      action()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isActive])
}
