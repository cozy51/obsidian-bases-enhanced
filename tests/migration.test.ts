import type { App } from 'obsidian';
import { describe, expect, it } from 'vitest';
import { Migration } from '../src/migration/migration';
import { defaultEnhancedSettings, normalizeEnhancedSettings, type EnhancedSettings } from '../src/settings/enhanced-settings';
import { SettingsStore } from '../src/settings/settings-store';

const VISUALS = 'config/plugins/bases-pill-colors/data.json';
const UTILITIES = 'config/plugins/bases-utilities/data.json';
const option = (value: string, name: string) => ({ propertyId: 'note.status', value, override: { kind: 'preset', name } });

function setup(files: Record<string, string>, failOn?: string) {
	const disk = new Map(Object.entries(files));
	const folders = new Set<string>();
	const adapter = {
		exists: async (path: string) => disk.has(path) || folders.has(path),
		read: async (path: string) => disk.get(path) ?? '',
		mkdir: async (path: string) => { folders.add(path); },
		write: async (path: string, text: string) => {
			if (failOn && path.includes(failOn)) throw new Error('disk full');
			disk.set(path, text);
		},
	};
	const form = (raw: unknown) => JSON.parse(JSON.stringify(SettingsStore.persistenceSnapshot(
		SettingsStore.compactForPersistence(SettingsStore.normalize(raw)),
	))) as Record<string, unknown>;
	const state = { visuals: form({}), enhanced: defaultEnhancedSettings(), saves: 0 };
	const migration = new Migration({ vault: { configDir: 'config', adapter } } as unknown as App, {
		folder: 'config/plugins/bases-enhanced',
		currentText: () => JSON.stringify(state.visuals),
		visuals: () => state.visuals,
		enhanced: () => state.enhanced,
		save: async (visuals, enhanced) => {
			if (visuals) state.visuals = form(visuals);
			state.enhanced = normalizeEnhancedSettings(enhanced);
			state.saves += 1;
		},
	});
	const source = form({
		schemaVersion: 11,
		options: { a: option('Done', 'green'), b: option('Open', 'red') },
		propertyStrategies: { 'note.status': { mode: 'single', preset: 'blue', wrapPills: true } },
	});
	return { disk, state, migration, form, source, run: () => migration.run(new Date('2026-01-02T03:04:05Z')) };
}

function sources() {
	const { source } = setup({});
	return {
		[VISUALS]: JSON.stringify(source),
		[UTILITIES]: JSON.stringify({ controlPosition: 'both', leftClickColumnSearch: false, newButtonActions: { 'a.base::View': { type: 'command', commandId: 'x:y', commandName: 'Y' } } }),
	};
}

describe('settings migration', () => {
	it('takes over both plugins, makes a backup first, and leaves their files alone', async () => {
		const files = sources();
		const test = setup(files);
		const result = await test.run();
		expect(result.outcomes.map(({ status }) => status)).toEqual(['migrated', 'migrated']);
		expect(Object.values(test.state.visuals.options as object).map((entry: { value: string }) => entry.value).sort()).toEqual(['Done', 'Open']);
		expect(test.state.visuals.propertyStrategies).toMatchObject({ 'note.status': { mode: 'single', wrapPills: true } });
		expect(test.state.enhanced).toMatchObject({ controlPosition: 'both', leftClickColumnSearch: false });
		expect(Object.keys(test.state.enhanced.newButtonActions)).toEqual(['a.base::View']);
		expect(test.disk.get(VISUALS)).toBe(files[VISUALS]);
		expect(test.disk.get(UTILITIES)).toBe(files[UTILITIES]);
		expect(test.disk.get(`${result.backup}/bases-pill-colors.json`)).toBe(files[VISUALS]);
		expect(test.disk.get(`${result.backup}/bases-utilities.json`)).toBe(files[UTILITIES]);
		expect(test.disk.has(`${result.backup}/bases-enhanced.json`)).toBe(true);
	});

	it('changes nothing when it runs again', async () => {
		const test = setup(sources());
		await test.run();
		const before = JSON.stringify([test.state.visuals, test.state.enhanced]);
		const size = test.disk.size;
		const again = await test.run();
		expect(again).toMatchObject({ backup: null, outcomes: [{ status: 'unchanged' }, { status: 'unchanged' }] });
		expect(JSON.stringify([test.state.visuals, test.state.enhanced])).toBe(before);
		expect(test.disk.size).toBe(size);
		expect(test.state.saves).toBe(1);
	});

	it('keeps what is set here, also what was changed after the first run', async () => {
		const test = setup(sources());
		const own = test.form({ options: { a: option('Done', 'purple') } });
		test.state.visuals = own;
		await test.run();
		const colors = Object.fromEntries(Object.values(test.state.visuals.options as Record<string, ReturnType<typeof option>>)
			.map((entry) => [entry.value, entry.override.name]));
		// The names this version uses for the colours saved as purple and red; green was not taken over.
		expect(colors).toEqual({ Done: 'wisteria', Open: 'pomegranate' });
		test.state.enhanced = { ...test.state.enhanced, controlPosition: 'top', leftClickColumnSearch: true };
		await test.run();
		expect(test.state.enhanced).toMatchObject({ controlPosition: 'top', leftClickColumnSearch: true });
	});

	it('saves nothing when the backup fails', async () => {
		const test = setup(sources(), 'backups');
		await expect(test.run()).rejects.toThrow('disk full');
		expect(test.state.saves).toBe(0);
	});

	it('skips settings that are missing, broken or from a newer version', async () => {
		expect((await setup({}).run()).outcomes.map(({ status }) => status)).toEqual(['missing', 'missing']);
		const test = setup({ [VISUALS]: '{"schemaVersion": 999}', [UTILITIES]: '{broken' });
		expect((await test.run()).outcomes.map(({ status }) => status)).toEqual(['newer', 'unreadable']);
		expect(test.state.saves).toBe(0);
	});
});
