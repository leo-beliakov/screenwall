import type { ReactNode } from 'react'
import { isPlainLeftClick, navigate } from './router.ts'
import type { HistoryState } from './router.ts'

/** A real link, so Cmd-click opens a new tab, that stays in this tab on a plain click. */
export function Link(props: {
  to: string
  className?: string
  title?: string
  current?: boolean
  state?: HistoryState
  children: ReactNode
}) {
  return (
    <a
      href={props.to}
      className={props.className}
      title={props.title}
      aria-current={props.current ? 'page' : undefined}
      onClick={(event) => {
        if (!isPlainLeftClick(event)) return
        event.preventDefault()
        navigate(props.to, { state: props.state })
      }}
    >
      {props.children}
    </a>
  )
}
