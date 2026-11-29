import type { ProjectData } from './api.ts'
import { useCopyButton } from './copyText.ts'

const LAYOUT_EXAMPLE: [line: string, comment?: string][] = [
  ['screenwall/'],
  ['  1_current/          ', 'a page'],
  ['    1_home/           ', 'a group, shown as one row'],
  ['      1_empty.png     ', 'a picture'],
  ['      2_full.png'],
  ['    2_settings/'],
  ['      1_main.png'],
]

/** What a project with no pictures shows: how the folder is laid out, and what to tell an agent. */
export function EmptyProject({ project }: { project: ProjectData }) {
  const [copied, copy] = useCopyButton()
  const sentence = `Make Screenwall pictures of this app's screens. The folder rules are in ${project.guidePath}.`
  return (
    <div className="empty-project">
      <h1 className="page-title">No pictures here yet</h1>
      <pre className="layout-example">
        {LAYOUT_EXAMPLE.map(([line, comment]) => (
          <span key={line}>
            {line}
            {comment && <span className="layout-comment">{comment}</span>}
            {'\n'}
          </span>
        ))}
      </pre>
      <p className="hint">To have an agent make them, paste this:</p>
      <div className="agent-sentence">
        <p>{sentence}</p>
        <button type="button" className="button" onClick={() => copy(sentence)}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  )
}
