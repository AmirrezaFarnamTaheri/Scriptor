import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores([
    'dist',
    '**/dist/**',
    'dist-ssr',
    'dist-e2e',
    'dist-visual-e2e',
    'target',
    '**/target/**',
    'node_modules',
    'apps/desktop/src-tauri/target',
    'test-results',
    'playwright-report',
    'coverage',
    'public/reader/vendor',
    // Review scratch space: downloaded reference implementations, browser
    // traces and captured evidence. These are gitignored build inputs, not
    // first-party sources, and they carry their own toolchain configuration
    // (for example a Next.js `eslint.config.mjs`) that ESLint would otherwise
    // pick up and fail to load.
    'artifacts',
    '**/artifacts/**',
  ]),
  {
    files: ['**/*.{js,mjs,cjs}'],
    extends: [js.configs.recommended],
    languageOptions: {
      globals: globals.node,
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['public/reader/*-viewer.js'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      globals: globals.browser,
    },
    rules: {
      'react-hooks/set-state-in-effect': 'error',
      'react-hooks/refs': 'error',
      'react-refresh/only-export-components': ['error', { allowConstantExport: true }],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      'no-control-regex': 'off',
    },
  },
])
