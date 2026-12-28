import tseslint from 'typescript-eslint';
import obsidianmd from 'eslint-plugin-obsidianmd';
import globals from 'globals';
import { defineConfig, globalIgnores } from 'eslint/config';

export default defineConfig(
	globalIgnores([
		'node_modules',
		'dist',
		'esbuild.config.mjs',
		'version-bump.mjs',
		'versions.json',
		'main.js',
		'package.json',
		'package-lock.json',
		'tsconfig.json',
	]),
	{
		languageOptions: {
			globals: { ...globals.browser },
			parserOptions: {
				projectService: {
					allowDefaultProject: ['eslint.config.mts', 'manifest.json'],
				},
				tsconfigRootDir: import.meta.dirname,
				extraFileExtensions: ['.json'],
			},
		},
	},
	...obsidianmd.configs.recommended,
	{
		files: ['tests/**/*.mjs', 'scripts/**/*.mjs'],
		extends: [tseslint.configs.disableTypeChecked],
		languageOptions: { globals: { ...globals.browser, ...globals.node }, parserOptions: { projectService: false } },
		rules: {
			// These run outside Obsidian and report to the terminal.
			'obsidianmd/rule-custom-message': 'off',
			'obsidianmd/no-nodejs-modules': 'off',
			'obsidianmd/hardcoded-config-path': 'off',
			'obsidianmd/prefer-window-timers': 'off',
			'obsidianmd/prefer-get-language': 'off',
			'no-restricted-globals': 'off',
		},
	},
	{
		files: ['tests/**/*.ts'],
		languageOptions: { globals: { ...globals.node } },
	},
	{
		files: ['tests/setup.ts'],
		rules: {
			// The setup file defines these Obsidian DOM helpers for jsdom.
			'obsidianmd/prefer-create-el': 'off',
		},
	},
);
