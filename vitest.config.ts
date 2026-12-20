import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.ts'

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'jsdom',
      setupFiles: ['src/test/setup.ts'],
      include: ['src/**/*.test.{ts,tsx}', 'server/**/*.test.ts'],
      // Live Supabase tests only run when explicitly requested (npm run test:integration).
      exclude: ['**/node_modules/**', '**/*.integration.test.ts'],
      restoreMocks: true,
    },
  }),
)
