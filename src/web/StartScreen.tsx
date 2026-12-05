import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { loadStartScreen, openFolder, pickFolder, removeRecentProject } from './api.ts'
import type { RecentProjectSummary, StartScreenData } from './api.ts'
import { Link } from './Link.tsx'
import { addressOf, historyState, navigate } from './router.ts'
import { formatTimeAgo } from './time.ts'
import { useNow } from './useNow.ts'

/** Open a folder, or one of the recent projects. */
export function StartScreen() {
  const [data, setData] = useState<StartScreenData | null>(null)
  const [problem, setProblem] = useState<string | null>(historyState()?.notice ?? null)

  useEffect(() => {
    document.title = 'Screenwall'
    loadStartScreen().then(setData, () => setProblem('Can’t reach Screenwall. Is it still running?'))
  }, [])

  async function openProject(open: () => Promise<{ slug: string } | { cancelled: true }>) {
    try {
      const result = await open()
      if ('slug' in result) navigate(addressOf(result.slug))
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error))
    }
  }

  async function removeProject(slug: string) {
    await removeRecentProject(slug)
    setData(await loadStartScreen())
  }

  if (data === null) return <main className="start">{problem && <p className="problem">{problem}</p>}</main>
  return (
    <main className="start">
      {data.canPickFolder ? (
        <button type="button" className="button primary" onClick={() => openProject(pickFolder)}>
          Open folder
        </button>
      ) : (
        <FolderPathForm onOpen={(folder) => openProject(() => openFolder(folder))} />
      )}
      {problem && <p className="problem">{problem}</p>}
      {data.recentProjects.length === 0 ? (
        <p className="hint">Open an app’s folder to see its screens.</p>
      ) : (
        <RecentProjects projects={data.recentProjects} onRemove={removeProject} />
      )}
    </main>
  )
}

// Away from the Mac there's no folder picker to ask, so you type the path instead.
function FolderPathForm({ onOpen }: { onOpen: (folder: string) => void }) {
  const [folder, setFolder] = useState('')
  function submit(event: FormEvent) {
    event.preventDefault()
    if (folder.trim() !== '') onOpen(folder.trim())
  }
  return (
    <form className="folder-form" onSubmit={submit}>
      <input
        className="field"
        value={folder}
        onChange={(event) => setFolder(event.target.value)}
        placeholder="Full path of an app’s folder, like ~/Projects/my-app"
        aria-label="Folder path"
      />
      <button type="submit" className="button primary">
        Open folder
      </button>
    </form>
  )
}

function RecentProjects(props: { projects: RecentProjectSummary[]; onRemove: (slug: string) => void }) {
  const now = useNow()
  return (
    <section className="recent">
      <h2 className="recent-title">Recent projects</h2>
      <ul className="recent-list">
        {props.projects.map((project) => (
          <li key={project.slug} className={project.folderExists ? 'recent-item' : 'recent-item missing'}>
            <RecentProjectLink project={project} now={now} />
            <button type="button" className="button quiet" onClick={() => props.onRemove(project.slug)}>
              Remove
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function RecentProjectLink({ project, now }: { project: RecentProjectSummary; now: number }) {
  const details = (
    <>
      <span className="recent-name">{project.name}</span>
      <span className="recent-folder">{project.folder}</span>
      <span className="recent-time">
        {project.folderExists ? `Opened ${formatTimeAgo(project.lastOpened, now)}` : 'Folder not found'}
      </span>
    </>
  )
  if (!project.folderExists) return <div className="recent-link">{details}</div>
  return (
    <Link to={addressOf(project.slug)} className="recent-link">
      {details}
    </Link>
  )
}
