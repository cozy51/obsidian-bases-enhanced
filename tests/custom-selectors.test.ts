import type { App } from 'obsidian';
import { describe, expect, it } from 'vitest';
import { readSelectors, SelectorMigration } from '../src/migration/custom-selectors';
import { defaultEnhancedSettings } from '../src/settings/enhanced-settings';
import { createDefinition } from '../src/utilities/property-select/definitions';

const SOURCE = 'config/plugins/custom-selectors/data.json';
const DATA = { selectors: [
	{ name: 'selector.status', options: ['a', 'b', 'a'], defaultFirst: true },
	{ name: 'category', options: ['x'] },
	{ name: 'category', options: ['second'] },
	{ name: 'selector.', options: [] },
] };
const scope = { folder: 'Tasks', subfolders: true, inProperties: true };

function setup(text: string | null, failBackup = false) {
	const disk = new Map<string, string>(text === null ? [] : [[SOURCE, text]]);
	const folders = new Set<string>();
	const adapter = {
		exists: async (path: string) => disk.has(path) || folders.has(path),
		read: async (path: string) => disk.get(path) ?? '',
		mkdir: async (path: string) => { folders.add(path); },
		write: async (path: string, content: string) => {
			if (failBackup) throw new Error('disk full');
			disk.set(path, content);
		},
	};
	const state = { enhanced: defaultEnhancedSettings(), saves: 0 };
	const migration = new SelectorMigration({ vault: { configDir: 'config', adapter } } as unknown as App, {
		folder: 'config/plugins/bases-enhanced',
		currentText: () => 'before',
		enhanced: () => state.enhanced,
		save: async (enhanced) => {
			state.enhanced = enhanced;
			state.saves += 1;
		},
	});
	return { disk, state, migration };
}

describe('taking over Custom Selectors', () => {
	it('reads finished entries, and the first one of a name', () => {
		expect(readSelectors(DATA)).toEqual([
			{ name: 'selector.status', options: ['a', 'b'], defaultFirst: true },
			{ name: 'category', options: ['x'], defaultFirst: false },
		]);
		expect(readSelectors({})).toEqual([]);
		expect(readSelectors({ selectors: 'x' })).toBeNull();
	});

	it('takes the chosen properties to a folder after a backup and leaves the source alone', async () => {
		const text = JSON.stringify(DATA);
		const { disk, state, migration } = setup(text);
		const result = await migration.run(['category'], scope, new Date('2026-01-02T03:04:05Z'));
		expect(result).toMatchObject({ added: 1, kept: 0 });
		expect(state.enhanced.selectProperties).toEqual([expect.objectContaining({ property: 'category', options: ['x'], ...scope })]);
		expect(disk.get(`${result.backup}/custom-selectors.json`)).toBe(text);
		expect(disk.get(`${result.backup}/bases-enhanced.json`)).toBe('before');
		expect(disk.get(SOURCE)).toBe(text);
	});

	it('keeps the choices that are here already and does nothing the second time', async () => {
		const { disk, state, migration } = setup(JSON.stringify(DATA));
		const own = createDefinition({ property: 'Category', folder: 'Tasks', options: ['mine'] });
		state.enhanced = { ...state.enhanced, selectProperties: [own] };
		expect(await migration.run(['category', 'selector.status'], scope)).toMatchObject({ added: 1, kept: 1 });
		expect(state.enhanced.selectProperties[0]).toBe(own);
		const files = disk.size;
		expect(await migration.run(['category', 'selector.status'], scope)).toEqual({ added: 0, kept: 2, backup: null });
		expect([state.saves, disk.size]).toEqual([1, files]);
		expect(await migration.run(['category'], { ...scope, folder: 'Other' })).toMatchObject({ added: 1 });
	});

	it('changes nothing without data, with broken data, or without a backup', async () => {
		expect(await setup(null).migration.detect()).toEqual({ status: 'missing' });
		const broken = setup('{');
		expect(await broken.migration.detect()).toEqual({ status: 'unreadable' });
		expect(await broken.migration.run(['category'], scope)).toEqual({ added: 0, kept: 0, backup: null });
		const full = setup(JSON.stringify(DATA), true);
		await expect(full.migration.run(['category'], scope)).rejects.toThrow('disk full');
		expect(full.state.saves).toBe(0);
	});
});
