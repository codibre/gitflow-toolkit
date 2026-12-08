import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Unit tests only: they never import vscode. The extension host suite
    // under test/integration runs with `npm run test:integration`.
    include: ['test/unit/**/*.test.ts'],
  },
});
