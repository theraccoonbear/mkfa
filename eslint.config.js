import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['build/', '.claude/', '**/node_modules/'] },
  js.configs.recommended,
  tseslint.configs.strict,
  prettier,
);
