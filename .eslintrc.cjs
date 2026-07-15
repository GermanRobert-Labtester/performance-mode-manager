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
      files: ['branches/tui/monitor-input.js', 'branches/tui/monitor-render.js'],
      rules: { 'no-control-regex': 'off' },
    },
  ],
};
