/// <reference types="vitest/config" />
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import { configDefaults } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

/** Output of a git command, or undefined where git (or the repository) isn't there. */
function git(...args: string[]): string | undefined {
  try {
    return execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || undefined
  } catch {
    return undefined
  }
}

// The build's identity: the commit, and its time, which orders versions (an APK built from a newer,
// unpushed commit is never "updated" back to an older published one). See src/ota.
const BUILD = git('rev-parse', '--short', 'HEAD') ?? 'dev'
const BUILD_TIME = Number(git('log', '-1', '--format=%ct')) || 0
/** The native level the web code needs from the APK (native-level.json; 1 when it can't be read). */
function minNative(): number {
  try {
    return Number(JSON.parse(readFileSync(new URL('./native-level.json', import.meta.url), 'utf8')).level) || 1
  } catch {
    return 1
  }
}

/** build.json in every build's output: what scripts/pack-android.mjs puts in the update manifest. */
const buildInfo = (): Plugin => ({
  name: 'build-info',
  apply: 'build',
  generateBundle() {
    this.emitFile({
      type: 'asset',
      fileName: 'build.json',
      source: JSON.stringify({ build: BUILD, time: BUILD_TIME, minNative: minNative() }),
    })
  },
})

// `--mode pages` builds for GitHub Pages, which serves the app under /fitness/.
// `--mode android` builds for the Capacitor app, which ships its files and needs no service worker.
export default defineConfig(({ mode }) => ({
  base: mode === 'pages' ? '/fitness/' : '/',
  define: {
    __BUILD__: JSON.stringify(BUILD),
    __BUILD_TIME__: JSON.stringify(BUILD_TIME),
  },
  plugins: [
    buildInfo(),
    react(),
    tailwindcss(),
    VitePWA({
      disable: mode === 'android',
      registerType: 'autoUpdate',
      // The icons are the family's clipboard in NoneFit's green (Folhas 2), ready-made in public/.
      includeAssets: ['favicon.svg', 'favicon.ico', 'apple-touch-icon-180x180.png'],
      manifest: {
        name: 'NoneFit',
        short_name: 'NoneFit',
        description: 'Treinos, corpo, hábitos, alimentação e água em um só lugar.',
        lang: 'pt-BR',
        theme_color: '#15161a',
        background_color: '#15161a',
        display: 'standalone',
        start_url: '.',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-192x192.png', sizes: '192x192', type: 'image/png', purpose: 'maskable' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          { name: 'Água', url: './#/agua' },
          { name: 'Registrar peso', url: './#/corpo?novo=peso' },
        ],
      },
      workbox: {
        // The fonts too, so the app keeps its look offline; only the latin files, not latin-ext or the others (for
        // alphabets the app doesn't use: the browser only asks for them when one shows up).
        globPatterns: [
          '**/*.{js,css,html,svg,png,ico,webmanifest}',
          '**/inter-latin-wght-*.woff2',
          '**/barlow-condensed-latin-[0-9]*.woff2',
        ],
      },
    }),
  ],
  build: {
    // ECharts alone is ~540 kB; it only loads with the pages that draw charts.
    chunkSizeWarningLimit: 600,
    // painel.html: the side handle's panel on Android (src/panel), a page of its own beside the app.
    rollupOptions: { input: { index: 'index.html', painel: 'painel.html' } },
  },
  test: {
    environment: 'node',
    // Worktrees of parallel sessions live under .claude/ and carry their own copy of the tests.
    exclude: [...configDefaults.exclude, '.claude/**'],
  },
}))
