import { useEffect, useRef, useState } from 'react'

const COPIED_MESSAGE_MS = 1_500

/** Copies text and returns whether it worked. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return copyTextTheOldWay(text)
  }
}

/** A copy action plus whether to show "Copied" right now. */
export function useCopyButton(): [boolean, (text: string) => void] {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])

  function copy(text: string) {
    copyText(text).then((worked) => {
      if (!worked) return
      setCopied(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setCopied(false), COPIED_MESSAGE_MS)
    })
  }
  return [copied, copy]
}

function copyTextTheOldWay(text: string): boolean {
  const field = document.createElement('textarea')
  field.value = text
  field.style.position = 'fixed'
  field.style.opacity = '0'
  document.body.append(field)
  field.select()
  const worked = document.execCommand('copy')
  field.remove()
  return worked
}
