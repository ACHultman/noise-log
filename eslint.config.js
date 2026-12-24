import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    // backend/ has its own dependencies and is linted by its own CI job with eslint.backend.config.js.
    ignores: [
      'dist',
      'dist-crowd',
      'dist-mcp',
      'node_modules',
      'test-results',
      'playwright-report',
      'backend',
      'src/app/crowd/areas-geo.ts',
      'src/app/crowd/demo-cells.ts',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.ts'],
    extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      // Indexing with noUncheckedIndexedAccess makes `!` the honest choice in a few tests.
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/non-nullable-type-assertion-style': 'off',
      '@typescript-eslint/dot-notation': 'off',
      // Indexed loops are deliberate in the signal code.
      '@typescript-eslint/prefer-for-of': 'off',
    },
  },
  {
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: {
        console: 'readonly',
        process: 'readonly',
        URL: 'readonly',
        fetch: 'readonly',
        window: 'readonly',
        AudioContext: 'readonly',
        MediaDevices: 'readonly',
      },
    },
  },
  {
    // The service worker is generated; its source is a string in scripts/build-sw.mjs.
    files: ['src/app/audio/meter.worklet.ts'],
    rules: { '@typescript-eslint/no-extraneous-class': 'off' },
  },
);
