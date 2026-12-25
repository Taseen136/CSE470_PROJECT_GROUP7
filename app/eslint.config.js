const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
  { ignores: ['node_modules/', 'data/', 'src/core/public/css/'] },
  js.configs.recommended,
  { files: ['**/*.js'], languageOptions: { ecmaVersion: 2024, sourceType: 'commonjs', globals: globals.node }, rules: { eqeqeq: ['error', 'smart'], 'no-var': 'error', 'prefer-const': 'error' } },
  { files: ['src/core/public/js/*.js'], languageOptions: { globals: globals.browser } },
];
