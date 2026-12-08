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
      'adapters/**',
      'test/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    files: ['**/*.ts'],
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
);
