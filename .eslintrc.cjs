module.exports = {
  root: true,
  env: {
    browser: true,
    es2022: true,
    node: true,
  },
  parserOptions: {
    ecmaVersion: 'latest',
    sourceType: 'module',
  },
  extends: ['eslint:recommended'],
  rules: {
    'no-empty': ['error', { allowEmptyCatch: true }],
    'no-unused-vars': ['warn', {
      argsIgnorePattern: '^_',
      caughtErrors: 'none',
    }],
  },
  overrides: [
    {
      files: ['**/*.cjs'],
      parserOptions: { sourceType: 'script' },
    },
    {
      // TypeScript: TUI + tests
      files: ['branches/tui/**/*.{ts,tsx}', 'tests/**/*.{ts,tsx}'],
      parser: '@typescript-eslint/parser',
      plugins: ['@typescript-eslint'],
      extends: [
        'eslint:recommended',
        'plugin:@typescript-eslint/recommended',
      ],
      rules: {
        'no-unused-vars': 'off',
        '@typescript-eslint/no-unused-vars': ['warn', {
          argsIgnorePattern: '^_',
          caughtErrors: 'none',
          varsIgnorePattern: '^_',
        }],
        '@typescript-eslint/no-explicit-any': 'off',
        '@typescript-eslint/no-require-imports': 'off',
        '@typescript-eslint/ban-ts-comment': 'off',
        '@typescript-eslint/no-empty-object-type': 'off',
        'no-empty': ['error', { allowEmptyCatch: true }],
      },
    },
    {
      files: [
        'branches/tui/monitor-input.ts',
        'branches/tui/monitor-render.ts',
      ],
      rules: { 'no-control-regex': 'off' },
    },
    {
      // Shared + GUI remain plain JavaScript
      files: ['branches/shared/**/*.js', 'branches/gui/**/*.{js,cjs}'],
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
      },
    },
  ],
};
