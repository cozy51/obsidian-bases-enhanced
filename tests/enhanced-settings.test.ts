import { describe, expect, it, vi } from 'vitest';
import {
	defaultEnhancedSettings,
	EnhancedSettingsStore,
	FEATURES,
	normalizeEnhancedSettings,
	serializeEnhancedSettings,
} from '../src/settings/enhanced-settings';
import {
	readViewSettings,
	resetColumnLayouts,
	resetViewLayout,
	setColumnLayouts,
	setPagination,
	setRowHeight,
	VIEW_KEY,
} from '../src/settings/view-settings';
import { createDefinition } from '../src/utilities/property-select/definitions';
import { applyColumnLayout, clearColumnLayout } from '../src/visuals/column-layout';

function config(block?: unknown) {
	const values = new Map<string, unknown>(block === undefined ? [] : [[VIEW_KEY, block]]);
	return {
		values,
		get: (key: string) => values.get(key),
		set: (key: string, value: unknown) => { values.set(key, value); },
	} as never as Parameters<typeof setRowHeight>[0] & { values: Map<string, unknown> };
}

describe('plugin settings', () => {
	it('turns every feature on by default and reads broken data as the defaults', () => {
		const settings = normalizeEnhancedSettings({ features: { pagination: 'yes' }, controlPosition: 'left', newButtonActions: [] });
		expect(FEATURES.every((feature) => settings.features[feature])).toBe(true);
		expect(settings.controlPosition).toBe(defaultEnhancedSettings().controlPosition);
	});

	it('keeps fields it does not know', () => {
		const raw = { controlPosition: 'both', later: { exact: [1, 2] } };
		expect(serializeEnhancedSettings(normalizeEnhancedSettings(raw))).toMatchObject(raw);
	});

	it('turns one feature off, saves, and tells its listeners', () => {
		const save = vi.fn();
		const store = new EnhancedSettingsStore(defaultEnhancedSettings(), save);
		const listener = vi.fn();
		const stop = store.subscribe(listener);
		store.setFeature('textWrap', false);
		expect(store.isEnabled('textWrap')).toBe(false);
		expect(store.isEnabled('pillWrap')).toBe(true);
		expect(save).toHaveBeenCalledOnce();
		stop();
		store.setFeature('textWrap', true);
		expect(listener).toHaveBeenCalledOnce();
	});
});

describe('the choices of properties', () => {
	it('are saved, changed and removed, and stay in data.json', () => {
		const save = vi.fn();
		const store = new EnhancedSettingsStore(defaultEnhancedSettings(), save);
		const first = createDefinition({ property: 'a', options: ['1'] });
		const second = createDefinition({ property: 'b', folder: 'B' });
		store.saveSelectDefinition(first);
		store.saveSelectDefinition(second);
		store.saveSelectDefinition({ ...first, options: ['2'] });
		expect(store.settings.selectProperties.map(({ options }) => options)).toEqual([['2'], []]);
		const stored = JSON.parse(JSON.stringify(serializeEnhancedSettings(store.settings))) as unknown;
		expect(normalizeEnhancedSettings(stored).selectProperties).toEqual(store.settings.selectProperties);
		store.removeSelectDefinition(first.id);
		expect(store.settings.selectProperties).toEqual([second]);
		expect(save).toHaveBeenCalledTimes(4);
	});
});

describe('view settings', () => {
	it('saves each column and keeps what a later version added', () => {
		const view = config({ version: 1, later: true, columns: { 'note.a': { align: 'left', later: 1 } } });
		expect(setColumnLayouts(view, ['note.a', 'note.b'], { align: 'center', pillTextWrap: true })).toBe(true);
		expect(view.values.get(VIEW_KEY)).toEqual({
			version: 1, later: true,
			columns: { 'note.a': { align: 'center', pillTextWrap: true, later: 1 }, 'note.b': { align: 'center', pillTextWrap: true } },
		});
		resetColumnLayouts(view, ['note.a', 'note.b']);
		expect(view.values.get(VIEW_KEY)).toEqual({ version: 1, later: true, columns: { 'note.a': { later: 1 } } });
	});

	it('never writes a block saved by a newer version', () => {
		const block = { version: 99, columns: { 'note.a': { align: 'left' } } };
		const view = config(block);
		const before = JSON.stringify(block);
		expect(setColumnLayouts(view, ['note.a'], { align: 'right' })).toBe(false);
		expect(setRowHeight(view, 'auto')).toBe(false);
		expect(setPagination(view, { enabled: false })).toBe(false);
		expect(resetViewLayout(view)).toBe(false);
		expect(JSON.stringify(view.values.get(VIEW_KEY))).toBe(before);
	});

	it('resets the layout of the view but not its pages', () => {
		const view = config();
		setColumnLayouts(view, ['note.a'], { valign: 'bottom' });
		setRowHeight(view, 'fixed', 5000);
		setPagination(view, { enabled: false, position: 'bottom' });
		expect(readViewSettings(view).rowHeight).toEqual({ mode: 'fixed', px: 600 });
		resetViewLayout(view);
		expect(readViewSettings(view)).toMatchObject({
			rowHeight: { mode: 'default' }, columns: {}, pagination: { enabled: false, position: 'bottom' },
		});
	});

	it('leaves no empty block behind', () => {
		const view = config();
		setColumnLayouts(view, ['note.a'], { align: 'center' });
		resetColumnLayouts(view, ['note.a']);
		expect(view.values.get(VIEW_KEY) ?? null).toBeNull();
	});
});

describe('column layout classes', () => {
	const all = { alignment: true, textWrap: true };

	it('aligns cells and headings independently', () => {
		const cell = document.body.createDiv();
		const heading = document.body.createDiv();
		const layout = { align: 'right', valign: 'bottom', headerAlign: 'center', textWrap: 'wrap', pillTextWrap: true } as const;
		applyColumnLayout(cell, layout, false, all);
		applyColumnLayout(heading, layout, true, all);
		expect([...cell.classList].sort()).toEqual(['be-align-right', 'be-pill-text-wrap', 'be-text-wrap', 'be-valign-bottom']);
		expect([...heading.classList]).toEqual(['be-align-center']);
	});

	it.each(['left', 'center', 'right'] as const)('combines %s with every vertical position', (align) => {
		for (const valign of ['top', 'middle', 'bottom'] as const) {
			const cell = document.body.createDiv();
			applyColumnLayout(cell, { align, valign }, false, all);
			expect([...cell.classList]).toEqual([`be-align-${align}`, `be-valign-${valign}`]);
		}
	});

	it('takes back only its own classes', () => {
		const cell = document.body.createDiv();
		cell.className = 'bases-td';
		applyColumnLayout(cell, { align: 'left', textWrap: 'nowrap' }, false, all);
		applyColumnLayout(cell, { align: 'left', textWrap: 'nowrap' }, false, { alignment: false, textWrap: true });
		expect(cell.className).toBe('bases-td be-text-nowrap');
		clearColumnLayout(cell);
		expect(cell.className).toBe('bases-td');
	});
});
