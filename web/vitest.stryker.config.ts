import { defineConfig, mergeConfig } from 'vitest/config';
import base from './vitest.config';

// Stryker copies web/ into a sandbox; player/ and backend/ beside it are not in it,
// so the two test files that read those cannot run there. The scopes one only
// compares two constant lists; the rest of its suite stays in.
export default mergeConfig(
  base,
  defineConfig({
    test: {
      exclude: [
        '**/node_modules/**',
        'src/__tests__/spotify-player-page.test.ts',
        'src/lib/__tests__/spotify-scopes-server.test.ts',
      ],
    },
  }),
);
