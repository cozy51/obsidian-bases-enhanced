import { FileView, TFile, type App } from 'obsidian';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaultEnhancedSettings, EnhancedSettingsStore } from '../src/settings/enhanced-settings';
import { createDefinition, type SelectDefinition } from '../src/utilities/property-select/definitions';
import { PropertySelect } from '../src/utilities/property-select/property-select';

const define = (change: Partial<SelectDefinition>) => createDefinition({ property: 'category', options: ['High', 'Low', 'その他'], ...change });
const menus = () => document.querySelectorAll('.be-select-menu');
const items = () => [...document.querySelectorAll<HTMLElement>('.be-select-menu__item')];
const labels = () => items().map((item) => item.querySelector('.be-select-menu__text')?.textContent);
const input = () => document.querySelector<HTMLInputElement>('.be-select-menu input')!;
const settle = () => new Promise((resolve) => window.setTimeout(resolve, 5));

function click(element: Element, init: MouseEventInit = {}): MouseEvent {
	const options = { bubbles: true, cancelable: true, detail: 1, ...init };
	element.dispatchEvent(new MouseEvent('pointerdown', options));
	element.dispatchEvent(new MouseEvent('mousedown', options));
	const event = new MouseEvent('click', options);
	element.dispatchEvent(event);
	return event;
}

function press(key: string, init: KeyboardEventInit = {}): void {
	document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
}

function type(text: string): void {
	input().value = text;
	input().dispatchEvent(new Event('input'));
}

function setup(definitions: SelectDefinition[], notes: Record<string, Record<string, unknown>>) {
	const store = new EnhancedSettingsStore({ ...defaultEnhancedSettings(), selectProperties: definitions }, () => undefined);
	const pane = document.body.createDiv();
	const root = pane.createDiv('bases-view');
	const body = root.createDiv('bases-tbody');
	const native = vi.fn();
	const updateProperty = vi.fn((file: TFile, name: string, value: unknown) => { notes[file.path]![name] = value; });
	const files = Object.keys(notes).map((path) => Object.assign(new TFile(), { path, name: path, basename: path, extension: 'md' }));
	const rows = files.map((file) => {
		const el = body.createDiv('bases-tr');
		for (const name of ['category', 'memo']) {
			const cell = el.createDiv({ cls: 'bases-td', attr: { 'data-property': `note.${name}` } });
			cell.createDiv({ cls: 'metadata-input-longtext', text: JSON.stringify(notes[file.path]![name] ?? ''), attr: { contenteditable: 'true', tabindex: '0' } });
			cell.addEventListener('click', native);
		}
		return { el, entry: { file } };
	});
	const controller = { viewContainerEl: root, getViewConfig: () => undefined, view: { rows, updateProperty } };
	const basesLeaf = { view: { containerEl: pane, controller } };

	const noteView = Object.assign(new (FileView as unknown as new () => FileView)(), { file: files[0]! });
	document.body.append(noteView.containerEl);
	const property = noteView.containerEl.createDiv({ cls: 'metadata-property', attr: { tabindex: '0' } });
	property.createEl('input', { cls: 'metadata-property-key-input' }).value = 'category';
	const propertyValue = property.createDiv('metadata-property-value');
	propertyValue.addEventListener('click', native);

	const app = {
		vault: { getMarkdownFiles: () => files },
		workspace: {
			on: () => ({}),
			getLeavesOfType: (kind: string) => kind === 'bases' ? [basesLeaf] : [],
			iterateAllLeaves: (visit: (leaf: unknown) => void) => [basesLeaf, { view: noteView }].forEach(visit),
		},
		metadataCache: { getFileCache: (file: TFile) => ({ frontmatter: notes[file.path] }) },
		fileManager: { processFrontMatter: async (file: TFile, change: (data: Record<string, unknown>) => void) => change(notes[file.path]!) },
	} as unknown as App;
	const select = new PropertySelect(app, store);
	select.start(() => undefined);
	const cell = (row: number, name = 'category') => rows[row]!.el.querySelector(`[data-property="note.${name}"] > div`)!;
	return { select, store, cell, native, notes, updateProperty, propertyValue, body, pane };
}

describe('choices in a table', () => {
	let test: ReturnType<typeof setup>;
	beforeEach(() => {
		test = setup([define({ folder: 'A' }), define({ folder: 'B', options: ['x', 'y'], allowEmpty: false, allowOther: true, inProperties: false })], {
			'A/1.md': { category: 'Low', memo: 'free' }, 'B/2.md': { category: 'x' }, 'C/3.md': { category: 'z' }, 'A/4.md': { category: 'old' },
		});
	});
	afterEach(() => {
		test.select.stop();
		document.body.replaceChildren();
	});

	it('shows every choice of the note\'s folder, whatever the value is', () => {
		const event = click(test.cell(0));
		expect(event.defaultPrevented).toBe(true);
		expect(test.native).not.toHaveBeenCalled();
		expect(labels()).toEqual(['High', 'Low', 'その他', 'Clear value']);
		expect(items().map((item) => item.getAttribute('aria-selected'))).toEqual(['false', 'true', 'false', 'false']);
		click(test.cell(1));
		expect(menus()).toHaveLength(1);
		expect(labels()).toEqual(['x', 'y']);
	});

	it('leaves a table as Obsidian drew it', () => {
		const before = test.body.innerHTML;
		click(test.cell(0));
		expect(test.body.innerHTML).toBe(before);
		press('Escape');
		expect(test.body.innerHTML).toBe(before);
	});

	it('leaves other cells, other folders and other clicks to Obsidian', () => {
		click(test.cell(0, 'memo'));
		click(test.cell(2));
		click(test.cell(0), { ctrlKey: true });
		expect(test.native).toHaveBeenCalledTimes(3);
		expect(menus()).toHaveLength(0);
	});

	it('saves the choice to the note of the row', async () => {
		click(test.cell(0));
		items()[0]!.click();
		await settle();
		expect(test.updateProperty).toHaveBeenCalledOnce();
		expect(test.notes['A/1.md']).toEqual({ category: 'High', memo: 'free' });
		expect(menus()).toHaveLength(0);
	});

	it('does not save the value it has, or a cancelled choice', async () => {
		click(test.cell(0));
		items()[1]!.click();
		click(test.cell(0));
		press('Escape');
		click(test.cell(0));
		document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
		await settle();
		expect(menus()).toHaveLength(0);
		expect(test.updateProperty).not.toHaveBeenCalled();
	});

	it('keeps and shows a value that is not a choice', () => {
		click(test.cell(3));
		expect(labels()).toEqual(['old', 'High', 'Low', 'その他', 'Clear value']);
		expect(items()[0]!.getAttribute('aria-selected')).toBe('true');
	});

	it('filters while typing and offers no other value unless allowed', async () => {
		click(test.cell(0));
		type('ＨＩ');
		expect(labels()).toEqual(['High']);
		type('new');
		expect(items()).toHaveLength(0);
		press('Enter');
		expect(menus()).toHaveLength(1);
		press('Escape');
		click(test.cell(1));
		type('new');
		press('Enter');
		await settle();
		expect(test.notes['B/2.md']!.category).toBe('new');
	});

	it('works with the arrow keys, and not while Japanese is being converted', async () => {
		click(test.cell(0));
		press('ArrowDown');
		press('Enter', { isComposing: true });
		expect(menus()).toHaveLength(1);
		press('Enter');
		await settle();
		expect(test.notes['A/1.md']!.category).toBe('その他');
	});

	it('leaves a value empty', async () => {
		click(test.cell(0));
		items().at(-1)!.click();
		await settle();
		expect(test.notes['A/1.md']!.category).toBeNull();
	});

	it('opens for the keyboard editing of a table and closes on a second click', async () => {
		(test.cell(0) as HTMLElement).focus();
		await settle();
		expect(menus()).toHaveLength(1);
		click(test.cell(0));
		expect(menus()).toHaveLength(0);
	});

	it('works in the properties of a note, unless turned off there', async () => {
		click(test.propertyValue);
		expect(labels()).toEqual(['High', 'Low', 'その他', 'Clear value']);
		items()[0]!.click();
		await settle();
		expect(test.notes['A/1.md']!.category).toBe('High');
		test.store.update({ selectProperties: [define({ inProperties: false })] });
		click(test.propertyValue);
		expect(menus()).toHaveLength(0);
		expect(test.native).toHaveBeenCalledOnce();
	});

	it('leaves nothing after it is stopped, and does everything once after it is started again', async () => {
		click(test.cell(0));
		test.select.stop();
		expect(menus()).toHaveLength(0);
		click(test.cell(0));
		(test.cell(1) as HTMLElement).focus();
		await settle();
		expect(menus()).toHaveLength(0);
		expect(test.native).toHaveBeenCalledOnce();
		for (let count = 0; count < 3; count += 1) {
			test.select.start(() => undefined);
			test.select.start(() => undefined);
			if (count < 2) test.select.stop();
		}
		click(test.cell(0));
		expect(menus()).toHaveLength(1);
		items()[0]!.click();
		await settle();
		expect(test.updateProperty).toHaveBeenCalledOnce();
	});
});

describe('choices of a list', () => {
	it('stays open and keeps the items that are not choices', async () => {
		const test = setup([define({ allowEmpty: false })], { '1.md': { category: ['old', 'Low'] } });
		click(test.cell(0));
		items().find((item) => item.textContent === 'High')!.click();
		items().find((item) => item.textContent === 'Low')!.click();
		await settle();
		expect(menus()).toHaveLength(1);
		expect(test.notes['1.md']!.category).toEqual(['old', 'High']);
		items().find((item) => item.textContent === 'High')!.click();
		items()[0]!.click();
		await settle();
		// The last item stays when the property may not be empty.
		expect(test.notes['1.md']!.category).toEqual(['old']);
		test.select.stop();
		document.body.replaceChildren();
	});
});

describe('one value of a list', () => {
	const open = (value: unknown, definitions: SelectDefinition[] = [define({})], others: Record<string, Record<string, unknown>> = {}) => {
		const test = setup(definitions, { '1.md': { category: value, memo: ['m', 'n'] }, ...others });
		test.store.update({ selectionModes: { Category: 'single' } });
		click(test.cell(0));
		return test;
	};
	const choose = async (text: string) => {
		items().find((item) => item.textContent?.includes(text))!.click();
		await settle();
	};
	afterEach(() => document.body.replaceChildren());

	it('replaces the value, closes, and leaves a list', async () => {
		const test = open(['Low']);
		expect(document.querySelector('[aria-multiselectable]')).toBeNull();
		await choose('High');
		expect(menus()).toHaveLength(0);
		expect(test.notes['1.md']).toEqual({ category: ['High'], memo: ['m', 'n'] });
		expect(test.updateProperty).toHaveBeenCalledOnce();
		click(test.cell(0));
		await choose('High');
		expect(test.updateProperty).toHaveBeenCalledOnce();
		click(test.cell(0));
		await choose('Clear value');
		expect(test.notes['1.md']!.category).toBeNull();
		test.select.stop();
	});

	it('shows several old values, and changes them only by a choice', async () => {
		const test = open(['old', 'Low']);
		expect(items().filter((item) => item.getAttribute('aria-selected') === 'true')).toHaveLength(2);
		press('Escape');
		await settle();
		expect(test.notes['1.md']!.category).toEqual(['old', 'Low']);
		click(test.cell(0));
		await choose('Low');
		expect(test.notes['1.md']!.category).toEqual(['Low']);
		test.select.stop();
	});

	it('adds a new value where that is allowed', async () => {
		const test = open(['Low'], [define({ allowOther: true })]);
		type('New');
		press('Enter');
		await settle();
		expect(test.notes['1.md']!.category).toEqual(['New']);
		expect(test.store.settings.selectProperties[0]!.options).toEqual(['High', 'Low', 'その他', 'New']);
		expect(menus()).toHaveLength(0);
		test.select.stop();
	});

	it('keeps old and new choices of a note outside the folders with choices', async () => {
		const test = open(['Old'], [define({ folder: 'A' })]);
		type('New');
		press('Enter');
		await settle();
		click(test.cell(0));
		expect(labels()).toEqual(['Old', 'New', 'Clear value']);
		await choose('Clear value');
		click(test.cell(0));
		expect(labels()).toEqual(['Old', 'New', 'Clear value']);
		expect(test.store.settings.selectProperties).toHaveLength(2);
		expect(test.store.settings.selectProperties[0]!.options).toEqual(['High', 'Low', 'その他']);
		test.select.stop();
	});

	it('leaves other properties and values that are not lists to Obsidian', () => {
		const test = open('text', []);
		click(test.cell(0, 'memo'));
		expect(menus()).toHaveLength(0);
		expect(test.native).toHaveBeenCalledTimes(2);
		test.select.stop();
	});
});
