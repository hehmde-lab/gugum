import { readdirSync } from 'node:fs';
import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript';
import { importX } from 'eslint-plugin-import-x';
import hooks from 'eslint-plugin-react-hooks';
import ts from 'typescript-eslint';

const features = readdirSync('src/features', { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
const shell = ['src/App.tsx', 'src/main.tsx'];
const limits = { skipBlankLines: true, skipComments: true };

export default [
  { ignores: ['**/*.d.ts', '**/*.generated.*', '**/generated/**', 'dist/**'] },
  {
    files: ['src/**/*.{ts,tsx}', 'vite.config.ts'],
    languageOptions: { parser: ts.parser },
    plugins: { 'react-hooks': hooks, '@typescript-eslint': ts.plugin, 'import-x': importX },
    settings: {
      'import-x/resolver-next': [createTypeScriptImportResolver({ project: 'tsconfig.app.json' })],
      'import-x/parsers': { '@typescript-eslint/parser': ['.ts', '.tsx'] },
      'import-x/extensions': ['.js', '.jsx', '.ts', '.tsx'],
    },
    rules: {
      ...ts.configs.recommended.at(-1).rules,
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'error',
      'import-x/no-cycle': ['error', { ignoreExternal: true }],
      'import-x/no-restricted-paths': [
        'error',
        {
          zones: [
            {
              target: ['./src/shared', './src/api.ts', './src/session.ts'],
              from: ['./src/features', ...shell],
            },
            { target: './src/features', from: shell },
            ...features.map((name) => ({
              target: [
                ...shell,
                ...features
                  .filter((other) => other !== name)
                  .map((other) => './src/features/' + other),
              ],
              from: './src/features/' + name,
              except: ['./index.ts', './index.tsx'],
              message: 'Import another feature through its public entry point.',
            })),
          ],
        },
      ],
    },
  },
  {
    files: ['src/**/*.tsx'],
    ignores: ['**/*.test.tsx', '**/*.spec.tsx'],
    rules: {
      'max-lines': ['warn', { max: 300, ...limits }],
      'max-lines-per-function': ['warn', { max: 150, ...limits }],
    },
  },
  {
    files: shell,
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              regex: '(^|/)api($|[./])',
              allowTypeImports: true,
              message: 'Use a feature or session module for API requests.',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: "CallExpression[callee.name='fetch']",
          message: 'Keep network operations in feature modules.',
        },
        {
          selector: "FunctionDeclaration[id.name=/^[A-Z]/]:not([id.name='App'])",
          message: 'Keep feature components outside the shell.',
        },
        {
          selector:
            "VariableDeclarator[id.name=/^[A-Z]/]:not([id.name='App']) > :matches(ArrowFunctionExpression, FunctionExpression)",
          message: 'Keep feature components outside the shell.',
        },
      ],
    },
  },
];
