import { describe, expect, it } from 'vitest';
import {
	commonFolder,
	createDefinition,
	definitionsInUse,
	findDuplicate,
	normalizeDefinitions,
	parseOptions,
	renameFolder,
	resolveDefinition,
	type SelectDefinition,
} from '../src/utilities/property-select/definitions';

const define = (id: string, change: Partial<SelectDefinition> = {}) => createDefinition({ id, property: 'category', options: ['a'], ...change });

describe('choices for a folder', () => {
	const vault = define('vault');
	const top = define('top', { folder: '/', subfolders: false });
	const mail = define('mail', { folder: 'Mail' });
	const mailOnly = define('mail-only', { folder: 'Mail', subfolders: false });
	const deep = define('deep', { folder: 'Mail/2026' });
	const all = [vault, top, mail, mailOnly, deep];
	const found = (path: string, definitions = all, property = 'category') => resolveDefinition(definitions, property, path)?.id;

	it('uses the deepest folder, then the folder alone, then the vault', () => {
		expect(found('Mail/2026/01/a.md')).toBe('deep');
		expect(found('Mail/a.md')).toBe('mail-only');
		expect(found('Mail/old/a.md')).toBe('mail');
		expect(found('a.md')).toBe('top');
		expect(found('Tasks/a.md')).toBe('vault');
		expect(found('Mail/2026/01/a.md', [...all].reverse())).toBe('deep');
	});

	it('does not take a folder with a longer name for the folder', () => {
		expect(found('Mailbox/a.md', [mail])).toBeUndefined();
		expect(found('Mail/old/a.md', [mailOnly])).toBeUndefined();
	});

	it('compares property names as Obsidian does', () => {
		expect(found('a.md', [vault], 'Category')).toBe('vault');
		expect(found('a.md', [vault], 'categories')).toBeUndefined();
	});

	it('tells which choices a table uses, and whether a note has none', () => {
		expect(definitionsInUse([mail, deep], 'category', ['Mail/a.md', 'Mail/b.md', 'Mail/2026/a.md'])).toEqual({ used: [mail, deep], uncovered: false });
		expect(definitionsInUse([mail], 'category', ['Mail/a.md', 'b.md'])).toEqual({ used: [mail], uncovered: true });
		expect(definitionsInUse([mail], 'other', [])).toEqual({ used: [], uncovered: true });
	});

	it('finds a second definition for the same place', () => {
		expect(findDuplicate(all, define('new', { property: 'Category', folder: 'Mail' }))?.id).toBe('mail');
		expect(findDuplicate(all, define('new', { subfolders: false }))?.id).toBe('vault');
		expect(findDuplicate(all, define('new', { folder: 'Tasks' }))).toBeNull();
		expect(findDuplicate(all, mail)).toBeNull();
	});

	it('follows a renamed folder and the folders in it', () => {
		const renamed = renameFolder([vault, mail, deep, define('box', { folder: 'Mailbox' })], 'Mail', 'Inbox/Mail');
		expect(renamed.map(({ folder }) => folder)).toEqual([null, 'Inbox/Mail', 'Inbox/Mail/2026', 'Mailbox']);
		expect(renameFolder(all, 'Tasks', 'Work')).toBe(all);
	});

	it('proposes the folder that holds all notes of a table', () => {
		expect(commonFolder(['A/B/1.md', 'A/B/C/2.md'])).toBe('A/B');
		expect(commonFolder(['A/B/1.md', 'A/BC/2.md'])).toBe('A');
		expect(commonFolder(['A/1.md', '2.md'])).toBe('/');
		expect(commonFolder([])).toBe('/');
	});
});

describe('saved choices', () => {
	it('reads one option per line without empty lines and repeats', () => {
		expect(parseOptions(' a \r\n\nb\na\n')).toEqual(['a', 'b']);
	});

	it('survives broken data', () => {
		expect(normalizeDefinitions('x')).toEqual([]);
		const [first, second, ...rest] = normalizeDefinitions([
			null, { property: ' ' }, { id: 'a', property: ' p ', folder: '/A//B/', options: [1, 'x', 'x', null] }, { id: 'a', property: 'q', folder: 5, subfolders: false, allowOther: 'yes', allowEmpty: false },
		]);
		expect(rest).toEqual([]);
		expect(first).toMatchObject({ id: 'a', property: 'p', folder: 'A/B', subfolders: true, options: ['1', 'x'], allowOther: false, allowEmpty: true, inProperties: true });
		expect(second).toMatchObject({ property: 'q', folder: null, subfolders: false, options: [], allowOther: false, allowEmpty: false });
		expect(second?.id).not.toBe('a');
	});
});
