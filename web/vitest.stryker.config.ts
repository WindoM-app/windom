import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.config';

// Stryker copies web/ into a sandbox; the hosted player page beside web/ is not
// in it, so the one test that reads that page cannot run there. It mutates
// nothing Stryker mutates, so leaving it out costs no coverage of the code under test.
export default mergeConfig(
  base,
  defineConfig({ test: { exclude: ['**/node_modules/**', 'src/__tests__/spotify-player-page.test.ts'] } }),
);
