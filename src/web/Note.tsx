import MarkdownIt from 'markdown-it'
import { useMemo } from 'react'

// Notes are short markdown: bold, italics, lists, links and code. Raw HTML is shown as text, never run.
const markdown = new MarkdownIt({ html: false, linkify: true })
markdown.disable('image')
const renderLinkOpen = markdown.renderer.rules.link_open ?? ((tokens, index, options, _env, renderer) =>
  renderer.renderToken(tokens, index, options))
markdown.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
  tokens[index].attrSet('target', '_blank')
  tokens[index].attrSet('rel', 'noopener noreferrer')
  return renderLinkOpen(tokens, index, options, env, renderer)
}

/** A page's or group's note.md, rendered. */
export function Note({ text }: { text: string }) {
  const html = useMemo(() => markdown.render(text), [text])
  return <div className="note" dangerouslySetInnerHTML={{ __html: html }} />
}
