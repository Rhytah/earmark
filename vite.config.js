import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const supabaseUrl = (env.VITE_SUPABASE_URL || '').replace(/\/$/, '')

  return {
    plugins: [react()],
    optimizeDeps: {
      exclude: ['readany'],
    },
    assetsInclude: ['**/*.wasm'],
    server: {
      // Proxy Auth/REST through Vite in dev so browser extensions / CORS on
      // upstream 5xx responses don't mask the real error.
      proxy: supabaseUrl
        ? {
            '/__supabase': {
              target: supabaseUrl,
              changeOrigin: true,
              secure: true,
              rewrite: (path) => path.replace(/^\/__supabase/, ''),
              timeout: 60_000,
              proxyTimeout: 60_000,
            },
          }
        : undefined,
    },
  }
})
