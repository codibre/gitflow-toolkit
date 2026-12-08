import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    // Only the TypeScript packages are linted here; the CLI and its node
    // adapter are checked by make check.
    ignores: [
      '**/node_modules/**',
      'packages/*/dist/**',
      'packages/*/out/**',
      'packages/*/coverage/**',
      'packages/*/.vscode-test/**',
      // The CLI copy bundled into the extension package.
      'packages/vscode/cli/**',
      'packages/mcp/cli/**',
      'adapters/**',
      'test/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    // Build scripts run on Node.js.
    files: ['packages/*/*.mjs', 'packages/*/scripts/*.mjs'],
    languageOptions: {
      globals: { process: 'readonly', console: 'readonly', Buffer: 'readonly' },
    },
  },
  {
    files: ['**/*.ts'],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
);
