import { TextFileView, TFile, type App } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';
import { createDefinition } from '../src/utilities/property-select/definitions';
import { collectValues, kindOf, propertyNames, readValue, sameValue, saveValue, textsOf, toggleItem, toStored } from '../src/utilities/property-select/values';

function vault(notes: Record<string, Record<string, unknown>>, types: Record<string, string> = {}) {
	const files = Object.keys(notes).map((path) => Object.assign(new TFile(), { path, extension: 'md' }));
	const leaves: Array<{ view: unknown }> = [];
	const app = {
		vault: { getMarkdownFiles: () => files },
		metadataCache: { getFileCache: (file: TFile) => ({ frontmatter: notes[file.path] }) },
		metadataTypeManager: {
			getPropertyInfo: (name: string) => ({ widget: types[name] ?? 'text' }),
			getAllProperties: () => types,
		},
		workspace: { getLeavesOfType: () => leaves },
		fileManager: { processFrontMatter: vi.fn(async (file: TFile, change: (data: Record<string, unknown>) => void) => change(notes[file.path] ??= {})) },
	};
	return { app: app as unknown as App, files, leaves, notes, processFrontMatter: app.fileManager.processFrontMatter };
}

describe('the type of a value', () => {
	it('keeps what the note holds', () => {
		expect(kindOf('text', 5, [])).toBe('number');
		expect(kindOf('text', ['a'], [])).toBe('list');
		expect(kindOf('text', '5', ['1', '2'])).toBe('text');
		expect(kindOf('tags', undefined, [])).toBe('tags');
	});

	it('takes numbers only for a new property whose options are all numbers', () => {
		expect(kindOf('', undefined, ['1', '10'])).toBe('number');
		expect(kindOf('', undefined, ['01', '2'])).toBe('text');
		expect(kindOf('', undefined, ['1', 'a'])).toBe('text');
		expect(kindOf('', undefined, [])).toBe('text');
		expect(kindOf('text', undefined, ['1', '10'])).toBe('text');
	});

	it('does not save a text as a number, or the other way round', () => {
		expect(toStored('10', { kind: 'number', strict: true })).toBe(10);
		expect(toStored('10', { kind: 'text', strict: true })).toBe('10');
		expect(toStored('high', { kind: 'number', strict: true })).toBeUndefined();
		expect(toStored('high', { kind: 'number', strict: false })).toBe('high');
		expect(toStored('true', { kind: 'checkbox', strict: true })).toBe(true);
	});

	it('compares numbers and tags by their meaning', () => {
		expect(sameValue('5', '5.0', 'number')).toBe(true);
		expect(sameValue('5', '5.0', 'text')).toBe(false);
		expect(sameValue('#a', 'a', 'tags')).toBe(true);
	});

	it('changes one item of a list and keeps the others as they are', () => {
		expect(toggleItem(['a', { x: 1 }], 'b', 'list')).toEqual(['a', { x: 1 }, 'b']);
		expect(toggleItem(['a', { x: 1 }], 'a', 'list')).toEqual([{ x: 1 }]);
		expect(toggleItem([1, 2], '3', 'list')).toEqual([1, 2, 3]);
		expect(toggleItem('a', 'b', 'list')).toEqual(['a', 'b']);
		expect(toggleItem(null, 'b', 'list')).toEqual(['b']);
		expect(textsOf('a, b', 'tags')).toEqual(['a', 'b']);
	});
});

describe('reading and saving', () => {
	it('finds the property whatever its letter case', async () => {
		const { app, files, notes } = vault({ 'a.md': { Status: 'x', other: { exact: 1 } } });
		expect(readValue(app, files[0]!, createDefinition({ property: 'status' }))).toMatchObject({ raw: 'x', texts: ['x'], kind: 'text' });
		await saveValue(app, files[0]!, 'status', 'y');
		expect(notes['a.md']).toEqual({ Status: 'y', other: { exact: 1 } });
	});

	it('does not add an empty property to a note without it', async () => {
		const { app, files, notes } = vault({ 'a.md': {}, 'b.md': { p: ['x'] } });
		await saveValue(app, files[0]!, 'p', null);
		await saveValue(app, files[1]!, 'p', []);
		expect(notes).toEqual({ 'a.md': {}, 'b.md': { p: null } });
	});

	it('leaves saving to the table when it can', async () => {
		const { app, files, processFrontMatter } = vault({ 'a.md': {} });
		const updateProperty = vi.fn();
		await saveValue(app, files[0]!, 'p', 3, { updateProperty });
		expect(updateProperty).toHaveBeenCalledWith(files[0], 'p', 3);
		expect(processFrontMatter).not.toHaveBeenCalled();
	});

	it('saves an open editor of the note first', async () => {
		const { app, files, leaves, processFrontMatter } = vault({ 'a.md': {}, 'b.md': {} });
		const order: string[] = [];
		for (const file of files) {
			const view = Object.assign(new (TextFileView as unknown as new () => TextFileView)(), { file });
			view.save = async () => void order.push(file.path);
			leaves.push({ view });
		}
		processFrontMatter.mockImplementation(async () => void order.push('value'));
		await saveValue(app, files[0]!, 'p', 'x');
		expect(order).toEqual(['a.md', 'value']);
	});

	it('collects the values of the notes in the scope', () => {
		const { app } = vault({
			'A/1.md': { p: 'b' }, 'A/2.md': { P: ['a', 10, null] }, 'A/3.md': { p: 'two\nlines' }, 'B/4.md': { p: 'c', q: 1 },
		});
		expect(collectValues(app, { property: 'p', folder: 'A', subfolders: true })).toEqual(['10', 'a', 'b']);
		expect(propertyNames(app)).toEqual(['p', 'q']);
	});
});
