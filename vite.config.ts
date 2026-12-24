import { defineConfig } from 'vite'
import path from 'path'
import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'

const configDir = path.dirname(fileURLToPath(import.meta.url))

// The admin sidebar links to /admin/scholarships, which in production is a
// Firebase Hosting rewrite onto the Student Center Cloud Run service. The dev
// server knows nothing about firebase.json, so without this the SPA fallback
// swallows the path and serves the public homepage instead.
//
// Student Center runs under the same /admin/scholarships basePath on its own
// origin, so the path is passed through untouched. autoRewrite and
// cookieDomainRewrite point its redirects and cookies back at localhost, so a
// click stays on the dev server instead of jumping to the hosted origin.
//
// `server` applies to `vite dev` only - it has no effect on a build, and
// `vite preview` reads `preview` instead - so this cannot reach production.
const STUDENT_CENTER_ORIGIN =
  'https://student-center--wahome-foundation.europe-west4.hosted.app'

export default defineConfig({
  // Production is served from the root custom domain. VITE_BASE_PATH remains
  // available for explicit local or branch preview builds.
  base: process.env.VITE_BASE_PATH || '/',
  plugins: [
    react(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '@': path.resolve(configDir, './src'),
    },
  },
  server: {
    proxy: {
      '/admin/scholarships': {
        target: STUDENT_CENTER_ORIGIN,
        changeOrigin: true,
        secure: true,
        autoRewrite: true,
        cookieDomainRewrite: '',
      },
    },
  },
})
