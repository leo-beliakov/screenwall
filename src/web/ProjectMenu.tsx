import { useEffect, useRef, useState } from 'react'
import type { KeyboardEvent, RefObject } from 'react'
import { loadStartScreen, pickFolder } from './api.ts'
import type { ProjectData, RecentProjectSummary, StartScreenData } from './api.ts'
import { Link } from './Link.tsx'
import { addressOf, navigate } from './router.ts'

// The project's name at the top of the sidebar opens the project menu: the recent projects, to go straight to another
// one, then All projects, which is the start screen, and Open folder.

type CloseMenu = (options?: { focusButton?: boolean }) => void

const MENU_ITEMS = '[role="menuitem"]:not([aria-disabled="true"])'

/** The project's name, as a button that opens the project menu. */
export function ProjectMenu({ project }: { project: ProjectData }) {
  const [isOpen, setIsOpen] = useState(false)
  const startScreen = useStartScreen(isOpen)
  const menuRef = useRef<HTMLDivElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  useCloseOnClickOutside(menuRef, isOpen, setIsOpen)

  const closeMenu: CloseMenu = ({ focusButton = false } = {}) => {
    setIsOpen(false)
    if (focusButton) buttonRef.current?.focus()
  }
  const openMenuWithArrowKey = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowDown') return
    event.preventDefault()
    setIsOpen(true)
  }

  return (
    <div className="project-menu" ref={menuRef}>
      <button
        ref={buttonRef}
        type="button"
        className="project-menu-button"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((wasOpen) => !wasOpen)}
        onKeyDown={openMenuWithArrowKey}
      >
        <span>{project.name}</span>
        <ChevronIcon />
      </button>
      {isOpen && <MenuItems currentSlug={project.slug} startScreen={startScreen} onClose={closeMenu} />}
    </div>
  )
}

function MenuItems(props: { currentSlug: string; startScreen: StartScreenData | null; onClose: CloseMenu }) {
  const { currentSlug, startScreen, onClose } = props
  const itemsRef = useRef<HTMLDivElement>(null)
  const recentProjects = startScreen?.recentProjects ?? []
  useEffect(() => itemsRef.current?.querySelector<HTMLElement>(MENU_ITEMS)?.focus(), [])

  async function openFolderFromMenu() {
    onClose()
    if (!startScreen?.canPickFolder) return navigate('/')
    try {
      const result = await pickFolder()
      if ('slug' in result) navigate(addressOf(result.slug))
    } catch (error) {
      navigate('/', { state: { notice: error instanceof Error ? error.message : String(error) } })
    }
  }

  return (
    <div
      ref={itemsRef}
      className="project-menu-items"
      role="menu"
      aria-label="Projects"
      onKeyDown={(event) => moveFocusOrClose(event, onClose)}
    >
      {recentProjects.map((recent) => (
        <RecentProjectItem key={recent.slug} project={recent} isCurrent={recent.slug === currentSlug} onClose={onClose} />
      ))}
      {recentProjects.length > 0 && <div className="project-menu-separator" role="separator" />}
      <Link to="/" role="menuitem" className="project-menu-item" onClick={() => onClose()}>
        <CheckIcon />
        All projects
      </Link>
      <button type="button" role="menuitem" className="project-menu-item" onClick={openFolderFromMenu}>
        <CheckIcon />
        Open folder…
      </button>
    </div>
  )
}

// A project whose folder is gone stays in the list, greyed out, as on the start screen.
function RecentProjectItem(props: { project: RecentProjectSummary; isCurrent: boolean; onClose: CloseMenu }) {
  const { project, isCurrent, onClose } = props
  if (!project.folderExists) {
    return (
      <div role="menuitem" aria-disabled="true" className="project-menu-item missing" title="Folder not found">
        <CheckIcon />
        {project.name}
      </div>
    )
  }
  return (
    <Link
      to={addressOf(project.slug)}
      role="menuitem"
      className="project-menu-item"
      title={project.folder}
      current={isCurrent}
      onClick={() => onClose()}
    >
      <CheckIcon />
      {project.name}
    </Link>
  )
}

/** The arrow keys, Home and End move through the menu; Escape closes it, and so does tabbing out of it. */
function moveFocusOrClose(event: KeyboardEvent<HTMLDivElement>, onClose: CloseMenu) {
  if (event.key === 'Escape') return onClose({ focusButton: true })
  if (event.key === 'Tab') return onClose()
  const items = [...event.currentTarget.querySelectorAll<HTMLElement>(MENU_ITEMS)]
  const focusedIndex = items.indexOf(document.activeElement as HTMLElement)
  const nextIndex = findNextIndex(event.key, focusedIndex, items.length)
  if (nextIndex === null) return
  event.preventDefault()
  items[nextIndex]?.focus()
}

function findNextIndex(key: string, index: number, count: number): number | null {
  if (key === 'ArrowDown') return (index + 1) % count
  if (key === 'ArrowUp') return (index <= 0 ? count : index) - 1
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  return null
}

// Loaded when the page opens, so the menu is ready at once, and again each time it opens, so a project opened in
// another tab is in it too.
function useStartScreen(isMenuOpen: boolean): StartScreenData | null {
  const [startScreen, setStartScreen] = useState<StartScreenData | null>(null)
  const shouldLoad = isMenuOpen || startScreen === null

  useEffect(() => {
    if (!shouldLoad) return
    let isCurrent = true
    const keepIfCurrent = (data: StartScreenData) => isCurrent && setStartScreen(data)
    const ignoreProblem = () => {} // the menu still offers All projects and Open folder
    loadStartScreen().then(keepIfCurrent, ignoreProblem)
    return () => {
      isCurrent = false
    }
  }, [shouldLoad])

  return startScreen
}

function useCloseOnClickOutside(ref: RefObject<HTMLElement | null>, isOpen: boolean, setOpen: (isOpen: boolean) => void) {
  useEffect(() => {
    if (!isOpen) return
    const closeIfOutside = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', closeIfOutside)
    return () => document.removeEventListener('mousedown', closeIfOutside)
  }, [ref, isOpen, setOpen])
}

function ChevronIcon() {
  return (
    <svg className="project-menu-chevron" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M3 4.5 6 7.5 9 4.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  )
}

// Every item has one, so the names line up; only the open project's shows.
function CheckIcon() {
  return (
    <svg className="project-menu-check" width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M2.5 6.5 5 9 9.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}
