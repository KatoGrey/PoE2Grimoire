import { resolve } from 'node:path'
import { defineConfig } from 'electron-vite'
import react from '@vitejs/plugin-react'
import type { Plugin } from 'vite'

/**
 * Relax renderer Content-Security-Policy ONLY in Vite dev server mode so
 * `@vitejs/plugin-react`'s inline Refresh preamble and the Vite HMR WebSocket
 * can run. Production builds keep the strict CSP authored in `src/renderer/*.html`.
 */
export function relaxDevCsp(html: string): string {
  return html.replace(
    /<meta\b[^>]*http-equiv=["']Content-Security-Policy["'][^>]*>/gi,
    (tag) =>
      tag.replace(/content=(["'])([\s\S]*?)\1/i, (_match, quote: string, content: string) => {
        const relaxed = content
          .replace(/\bscript-src\s+'self'(?!\s+'unsafe-inline')/i, "script-src 'self' 'unsafe-inline'")
          .replace(/\bconnect-src\s+'self'(?!\s+ws:)/i, "connect-src 'self' ws: http:")
        return `content=${quote}${relaxed}${quote}`
      })
  )
}

export function devCspPlugin(): Plugin {
  return {
    name: 'poe2grimoire-dev-csp',
    apply: 'serve',
    transformIndexHtml(html) {
      return relaxDevCsp(html)
    }
  }
}

const DEFAULT_REPOSITORY = 'KatoGrey/PoE2Grimoire'

function isValidRepoSlug(repository?: string): repository is string {
  if (!repository || !/^[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(repository)) return false
  const [, name] = repository.split('/')
  return name !== '.' && name !== '..' && !name.includes('..')
}

export function releasesPage(repository?: string): string {
  return isValidRepoSlug(repository) ? 'https://github.com/' + repository + '/releases' : ''
}

const resolvedRepository = isValidRepoSlug(process.env.GITHUB_REPOSITORY)
  ? process.env.GITHUB_REPOSITORY
  : DEFAULT_REPOSITORY

export default defineConfig({
  main: {
    define: { __UPDATE_REPO__: JSON.stringify(resolvedRepository) },
    build: {
      externalizeDeps: true,
      rollupOptions: { input: { index: resolve('src/main/index.ts') } }
    },
    resolve: { alias: { '@shared': resolve('src/shared') } }
  },
  preload: {
    build: {
      externalizeDeps: true,
      rollupOptions: {
        input: { index: resolve('src/preload/index.ts') },
        // Sandboxed preloads must be CommonJS.
        output: { format: 'cjs', entryFileNames: '[name].cjs' }
      }
    },
    resolve: { alias: { '@shared': resolve('src/shared') } }
  },
  renderer: {
    root: resolve('src/renderer'),
    define: { __RELEASES_PAGE__: JSON.stringify(releasesPage(resolvedRepository)) },
    plugins: [react(), devCspPlugin()],
    resolve: { alias: { '@shared': resolve('src/shared'), '@r': resolve('src/renderer/src') } },
    build: {
      rollupOptions: {
        input: {
          codex: resolve('src/renderer/codex.html'),
          hud: resolve('src/renderer/hud.html'),
          companion: resolve('src/renderer/companion.html'),
          bubble: resolve('src/renderer/bubble.html')
        }
      }
    }
  }
})
