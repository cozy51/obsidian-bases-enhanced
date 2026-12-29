import { TFile, type App } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';
import { defaultEnhancedSettings, EnhancedSettingsStore, normalizeEnhancedSettings, serializeEnhancedSettings } from '../src/settings/enhanced-settings';
import { createDefinition } from '../src/utilities/property-select/definitions';
import { DefinitionActions } from '../src/utilities/property-select/definition-actions';
import { findSeveralValues, keepValue, normalizeSelectionModes, selectionModeOf, withSelectionMode } from '../src/utilities/property-select/selection-mode';
import { replaceItems } from '../src/utilities/property-select/values';

function vault(notes: Record<string, Record<string, unknown>>, types: Record<string, string> = { status: 'multitext', tags: 'tags', memo: 'text' }) {
	const files = Object.keys(notes).map((path) => Object.assign(new TFile(), { path, basename: path, extension: 'md' }));
	const app = {
		vault: { getMarkdownFiles: () => files },
		metadataCache: { getFileCache: (file: TFile) => ({ frontmatter: notes[file.path] }) },
		metadataTypeManager: { getPropertyInfo: (name: string) => ({ widget: types[name.toLowerCase()] ?? 'text' }) },
		workspace: { getLeavesOfType: () => [] },
		fileManager: { processFrontMatter: vi.fn(async (file: TFile, change: (data: Record<string, unknown>) => void) => change(notes[file.path]!)) },
	};
	return { app: app as unknown as App, processFrontMatter: app.fileManager.processFrontMatter };
}

describe('the setting', () => {
	it('is several values unless set, for each property by itself', () => {
		const modes = withSelectionMode({}, 'Status', 'single');
		expect(selectionModeOf({}, 'status')).toBe('multiple');
		expect(selectionModeOf(modes, 'status')).toBe('single');
		expect(selectionModeOf(modes, 'owner')).toBe('multiple');
		expect(withSelectionMode(modes, 'status', 'single')).toEqual({ status: 'single' });
		expect(withSelectionMode(modes, 'status', 'multiple')).toEqual({});
		expect(selectionModeOf({}, 'constructor')).toBe('multiple');
	});

	it('is read back after a restart, and damaged data is left out', () => {
		const settings = { ...defaultEnhancedSettings(), selectionModes: withSelectionMode({}, '状態', 'single'), unknown: { later: 1 } };
		const read = normalizeEnhancedSettings(JSON.parse(JSON.stringify(serializeEnhancedSettings(settings))));
		expect(read).toEqual(settings);
		expect(normalizeEnhancedSettings({}).selectionModes).toEqual({});
		expect(normalizeSelectionModes({ a: 'single', b: 'multiple', c: 3, ' ': 'single' })).toEqual({ a: 'single' });
		expect(normalizeSelectionModes(['a'])).toEqual({});
	});
});

describe('one value of a list', () => {
	it('replaces the others and keeps the form of an item', () => {
		expect(replaceItems(['a', 'b'], 'c', 'list')).toEqual(['c']);
		expect(replaceItems([1, 2], '2', 'list')).toEqual([2]);
		expect(replaceItems([1], '3', 'list')).toEqual([3]);
		expect(replaceItems('a', 'b', 'list')).toEqual(['b']);
		expect(replaceItems(null, 'b', 'list')).toEqual(['b']);
		expect(replaceItems(['#a', 'b'], 'a', 'tags')).toEqual(['#a']);
	});

	it('finds the notes with several values', () => {
		const { app } = vault({ 'b.md': { Status: ['x', 'y'] }, 'a.md': { status: ['x', 'x'] }, 'c.md': { status: ['x', null] }, 'd.md': { status: 'x, y' }, 'e.md': { tags: 'p, q' }, 'f.md': {} });
		expect(findSeveralValues(app, 'status').map(({ file, values }) => [file.path, values])).toEqual([['a.md', ['x', 'x']], ['b.md', ['x', 'y']]]);
		expect(findSeveralValues(vault({ 'a.md': { status: [1, '2', true] } }).app, 'status')).toMatchObject([{ values: ['1', '2', 'true'], raw: [1, '2', true] }]);
		expect(findSeveralValues(app, 'tags').map(({ values }) => values)).toEqual([['p', 'q']]);
	});

	it('changes a note only while it has the values the user saw', async () => {
		const notes = { 'a.md': { Status: ['x', 'y'], other: ['k', 'l'] } };
		const { app } = vault(notes);
		const [found] = findSeveralValues(app, 'status');
		notes['a.md'].Status = ['x', 'y', 'z'];
		expect(await keepValue(app, found!, 'status', 'y')).toBe(false);
		expect(notes['a.md'].Status).toEqual(['x', 'y', 'z']);
		notes['a.md'].Status = ['x', 'y'];
		expect(await keepValue(app, found!, 'status', 'y')).toBe(true);
		expect(notes['a.md']).toEqual({ Status: ['y'], other: ['k', 'l'] });
	});
});

describe('changing it', () => {
	it('touches no note and no choices when there is nothing to decide', () => {
		const { app, processFrontMatter } = vault({ 'a.md': { status: ['x'], tags: ['p', 'q'] } });
		const save = vi.fn();
		const store = new EnhancedSettingsStore(defaultEnhancedSettings(), save);
		const actions = new DefinitionActions(app, store, 'plugin');
		const done = vi.fn();
		actions.setMode('status', 'single', done);
		expect(actions.modeOf('status')).toBe('single');
		expect(actions.modeOf('tags')).toBe('multiple');
		actions.setMode('status', 'single', done);
		expect(save).toHaveBeenCalledOnce();
		actions.setMode('status', 'multiple', done);
		expect(store.settings.selectionModes).toEqual({});
		expect(done).toHaveBeenCalledTimes(2);
		expect(processFrontMatter).not.toHaveBeenCalled();
	});

	it('keeps the values in use as choices, until the property takes several again', () => {
		const { app } = vault({ 'a.md': { status: ['x'] }, 'b.md': { status: ['y'] } });
		const own = createDefinition({ property: 'tags', options: ['p'] });
		const store = new EnhancedSettingsStore({ ...defaultEnhancedSettings(), selectProperties: [own] }, () => undefined);
		const actions = new DefinitionActions(app, store, 'plugin');
		actions.setMode('status', 'single');
		actions.setMode('tags', 'single');
		expect(store.settings.selectProperties).toMatchObject([own, { property: 'status', options: ['x', 'y'], folder: null, allowOther: true, auto: true }]);
		expect(normalizeEnhancedSettings(serializeEnhancedSettings(store.settings))).toEqual(store.settings);
		store.addSelectOption(store.settings.selectProperties[1]!.id, 'z');
		expect(store.settings.selectProperties[1]!.options).toEqual(['x', 'y', 'z']);
		actions.setMode('status', 'multiple');
		actions.setMode('tags', 'multiple');
		expect(store.settings.selectProperties).toEqual([own]);
	});
});
