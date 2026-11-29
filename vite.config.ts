import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import { createScreenwall } from './src/server/server.ts'
import { defaultSettingsFilePath } from './src/server/settings.ts'

// `npm run build` builds the page into dist/, which the server hands out under /_screenwall/.
// `npm run dev` runs Vite with Screenwall's server behind it, answering its own routes.
export default defineConfig(({ command }) => ({
  root: 'src/web',
  base: command === 'build' ? '/_screenwall/' : '/',
  plugins: [react(), screenwallServerBehindVite()],
  build: { outDir: '../../dist', emptyOutDir: true },
  server: { host: '127.0.0.1', port: 5173 },
}))

function screenwallServerBehindVite(): Plugin {
  return {
    name: 'screenwall-server',
    configureServer(server) {
      const screenwall = createScreenwall({
        settingsFile: defaultSettingsFilePath(),
        pageFolder: null,
        guideFile: path.resolve('docs/guide.md'),
      })
      server.middlewares.use((request, response, next) => screenwall.handleRequest(request, response, next))
      server.httpServer?.on('close', () => screenwall.close())
    },
  }
}
