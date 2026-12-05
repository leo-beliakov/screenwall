import { ProjectScreen } from './ProjectScreen.tsx'
import { parseRoute, useLocationAddress } from './router.ts'
import { StartScreen } from './StartScreen.tsx'

export function App() {
  const route = parseRoute(useLocationAddress())
  if (route.screen === 'start') return <StartScreen />
  return <ProjectScreen key={route.project} route={route} />
}
