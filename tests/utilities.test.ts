import { describe, expect, it } from 'vitest';
import { columnKind, valueKind } from '../src/compatibility/column-kind';
import { columnValues, filterByColumn, suggest } from '../src/utilities/column-search/column-values';
import { fillTemplate } from '../src/utilities/new-button/template';
import { Pager } from '../src/utilities/pagination/pager';
import { HeightMap } from '../src/visuals/row-height/height-map';

const list = (...items: string[]) => ({
	length: () => items.length, get: (index: number) => items[index], toString: () => items.join(', '),
});
const empty = { toString: () => 'null' };
const entries = (...values: unknown[]) => values.map((value) => ({ getValue: () => value })) as never[];

describe('column search', () => {
	it('finds text in any case and list items, and leaves out empty values', () => {
		const all = entries('Alpha', 'beta', list('設計', 'ALPHA 2'), empty, null);
		filterByColumn(all, 'note.a', 'alpha');
		expect(all).toHaveLength(2);
	});

	it('offers each value once, list items one by one', () => {
		expect(columnValues(entries('10', '9', list('b', 'a'), 'b', empty), 'note.a')).toEqual(['9', '10', 'a', 'b']);
		expect(suggest(['beta', 'alphabet', 'bet'], 'bet')).toEqual(['bet', 'beta', 'alphabet']);
	});
});

describe('column types', () => {
	it.each([
		[7, 'number'], [{ data: 7 }, 'number'], ['text', 'text'], [{ data: 'text' }, 'text'],
		[list('a'), 'list'], [['a'], 'list'], [true, 'other'], [{ date: new Date() }, 'other'],
		[empty, null], ['  ', null], [null, null],
	])('reads %o as %s', (value, kind) => expect(valueKind(value)).toBe(kind));

	it('uses the type of the property when no row has a value', () => {
		const app = {
			workspace: { getLeavesOfType: () => [] },
			metadataTypeManager: { getPropertyInfo: (name: string) => ({ widget: { SEV: 'number', tags: 'tags' }[name] }) },
		} as never;
		const scope = document.createElement('div');
		expect(columnKind(app, scope, 'note.SEV')).toBe('number');
		expect(columnKind(app, scope, 'note.tags')).toBe('list');
		expect(columnKind(app, scope, 'formula.RPN')).toBe('other');
	});
});

describe('pages', () => {
	const page = (pager: Pager, count: number, size: number) => {
		const items = Array.from({ length: count }, (_, index) => index + 1);
		pager.apply(items, size);
		return items;
	};

	it('keeps the entries of the page', () => {
		const pager = new Pager();
		expect(page(pager, 25, 10)).toHaveLength(10);
		pager.goTo(2);
		expect(page(pager, 25, 10)).toEqual([21, 22, 23, 24, 25]);
		expect(pager.range).toEqual({ start: 21, end: 25 });
	});

	it('moves to the last page when a search leaves fewer results', () => {
		const pager = new Pager();
		page(pager, 100, 10);
		pager.goTo(9);
		expect(page(pager, 15, 10)).toEqual([11, 12, 13, 14, 15]);
		expect(page(pager, 0, 10)).toEqual([]);
		expect(pager.range).toEqual({ start: 0, end: 0 });
	});

	it('starts again when the page size changes, and shows all without one', () => {
		const pager = new Pager();
		page(pager, 100, 10);
		pager.goTo(5);
		expect(page(pager, 100, 20)[0]).toBe(1);
		expect(page(pager, 100, 0)).toHaveLength(100);
	});
});

describe('row offsets', () => {
	it('finds rows of different heights', () => {
		const rows = new HeightMap(3, (index) => [30, 100, 45][index] ?? 0);
		expect(rows.total).toBe(175);
		expect([-5, 0, 29, 30, 129, 130, 999].map((position) => rows.indexAt(position))).toEqual([0, 0, 0, 1, 1, 2, 2]);
		expect(new HeightMap(0, () => 1).indexAt(5)).toBe(-1);
	});

	it('looks up rows in a large table in few steps', () => {
		const rows = new HeightMap(100_000, (index) => 30 + index % 5);
		let reads = 0;
		const top = rows.top.bind(rows);
		rows.top = (index) => { reads += 1; return top(index); };
		expect(rows.indexAt(rows.total - 1)).toBe(99_999);
		expect(reads).toBeLessThan(25);
	});
});

it('fills in a template without reading "$" in the title as a pattern', () => {
	expect(fillTemplate('# {{title}} {{date}} {{time}} {{date:YYYY}}', '$& A')).toBe('# $& A 2026-01-02 09:30 <YYYY>');
});
