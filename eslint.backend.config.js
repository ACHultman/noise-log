// Lints backend/, which needs backend/node_modules for its types.
// Run from the repository root: npx eslint -c eslint.backend.config.js backend
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['backend/node_modules', 'backend/.tmp', 'backend/.wrangler'] },
  js.configs.recommended,
  {
    files: ['backend/**/*.ts'],
    extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/non-nullable-type-assertion-style': 'off',
      '@typescript-eslint/dot-notation': 'off',
      // The fuzz tests delete fields by name on purpose.
      '@typescript-eslint/no-dynamic-delete': 'off',
    },
  },
);
