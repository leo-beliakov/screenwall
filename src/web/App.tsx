import { ProjectScreen } from './ProjectScreen.tsx'
import { parseRoute, useLocationAddress } from './router.ts'
import { StartScreen } from './StartScreen.tsx'
import { useTabCheckIns } from './tabCheckIns.ts'

export function App() {
  useTabCheckIns()
  const route = parseRoute(useLocationAddress())
  if (route.screen === 'start') return <StartScreen />
  // Keyed by project, so each project's screen starts afresh, with nothing kept from the project before.
  return <ProjectScreen key={route.project} route={route} />
}
