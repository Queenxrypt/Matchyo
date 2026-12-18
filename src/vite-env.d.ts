/// <reference types="vite/client" />

// Only variables prefixed with VITE_ are exposed to browser code.
// Never add server secrets (service-role key, Fireworks API key) here.
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
