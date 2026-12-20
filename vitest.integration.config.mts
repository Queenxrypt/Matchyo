import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.mts'

/**
 * Runs auth tests against the real Supabase project configured in .env.local.
 * Creates one clearly labelled test account (matchyo-e2e-<timestamp>@...) per run.
 */
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'node',
      include: ['src/**/*.integration.test.ts'],
      testTimeout: 30_000,
    },
  }),
)
