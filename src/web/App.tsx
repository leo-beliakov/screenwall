import { ProjectScreen } from './ProjectScreen.tsx'
import { parseRoute, useLocationPath } from './router.ts'
import { StartScreen } from './StartScreen.tsx'

export function App() {
  const route = parseRoute(useLocationPath())
  if (route.screen === 'start') return <StartScreen />
  return <ProjectScreen key={route.project} route={route} />
}
