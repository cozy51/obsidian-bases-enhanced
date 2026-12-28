import esbuild from 'esbuild';
import process from 'process';
import { builtinModules } from 'node:module';

const banner = `/*
Bases Enhanced - https://github.com/cozy51/obsidian-bases-enhanced (MIT License)
This file is generated; the source is in the repository.
Includes work from Bases Visuals (Copyright (c) 2026 Gabriel, MIT), Bases Utilities
(Copyright (c) 2026 Bag of Tips, MIT), @gabrielbacha/bases-contract (Copyright (c) 2026
Gabriel Bacha, MIT) and yaml (Copyright Eemeli Aro, ISC). Full texts: THIRD_PARTY_NOTICES.md
*/`;

const production = process.argv[2] === 'production';
const context = await esbuild.context({
	banner: { js: banner },
	entryPoints: ['src/main.ts'],
	bundle: true,
	external: [
		'obsidian',
		'electron',
		'@codemirror/autocomplete',
		'@codemirror/collab',
		'@codemirror/commands',
		'@codemirror/language',
		'@codemirror/lint',
		'@codemirror/search',
		'@codemirror/state',
		'@codemirror/view',
		'@lezer/common',
		'@lezer/highlight',
		'@lezer/lr',
		...builtinModules,
	],
	format: 'cjs',
	target: 'es2021',
	logLevel: 'info',
	sourcemap: production ? false : 'inline',
	treeShaking: true,
	outfile: 'main.js',
	minify: production,
});

if (production) {
	await context.rebuild();
	await context.dispose();
} else {
	await context.watch();
}
