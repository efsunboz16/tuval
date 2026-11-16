import js from '@eslint/js';
import prettier from 'eslint-config-prettier/flat';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Shared flat config for every workspace.
 *
 * @param {object} options
 * @param {string} options.tsconfigRootDir Directory of the workspace's tsconfig.json (pass `import.meta.dirname`).
 * @param {string[]} [options.ignores] Extra glob patterns to ignore.
 */
export function createConfig({ tsconfigRootDir, ignores = [] }) {
  return defineConfig(
    globalIgnores(['dist/**', '.next/**', '.turbo/**', 'coverage/**', ...ignores]),
    js.configs.recommended,
    tseslint.configs.recommendedTypeChecked,
    {
      languageOptions: {
        globals: { ...globals.node },
        parserOptions: { projectService: true, tsconfigRootDir },
      },
      rules: {
        '@typescript-eslint/consistent-type-imports': 'error',
        '@typescript-eslint/no-unused-vars': [
          'error',
          { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
        ],
      },
    },
    {
      // Plain JS files (configs, scripts) are not part of any tsconfig.
      files: ['**/*.{js,mjs,cjs}'],
      extends: [tseslint.configs.disableTypeChecked],
    },
    prettier,
  );
}
