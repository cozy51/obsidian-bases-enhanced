import { afterEach, describe, expect, it } from 'vitest';
import { OptionsEditor } from '../src/utilities/property-select/options-editor';

const part = <T extends HTMLElement>(name: string, index = 0) => document.querySelectorAll<T>(`[data-part="${name}"]`)[index]!;

describe('editing the options', () => {
	afterEach(() => document.body.replaceChildren());

	it('adds, changes, moves and deletes', () => {
		const editor = new OptionsEditor(document.body.createDiv(), ['a', 'b']);
		const add = (text: string) => {
			part<HTMLInputElement>('add').value = text;
			part('add').dispatchEvent(new Event('input'));
			part('add-button').click();
		};
		add('c');
		add('a');
		expect(editor.value).toEqual(['a', 'b', 'c']);
		expect(document.querySelector('.be-options__message')!.textContent).not.toBe('');
		part('up', 2).click();
		expect(editor.value).toEqual(['a', 'c', 'b']);
		const text = part<HTMLInputElement>('text', 1);
		text.value = 'b';
		text.dispatchEvent(new Event('change'));
		expect(text.value).toBe('c');
		text.value = 'd';
		text.dispatchEvent(new Event('change'));
		part('delete', 0).click();
		expect(editor.value).toEqual(['d', 'b']);
	});

	it('keeps an option that was typed but not added', () => {
		const editor = new OptionsEditor(document.body.createDiv(), ['a']);
		part<HTMLInputElement>('add').value = 'b';
		part('add').dispatchEvent(new Event('input'));
		expect(editor.value).toEqual(['a', 'b']);
		expect(editor.add(['b', 'c'])).toBe(1);
		expect(editor.value).toEqual(['a', 'b', 'c']);
	});

	it('edits one option per line', () => {
		const editor = new OptionsEditor(document.body.createDiv(), ['a', 'b']);
		editor.button.click();
		const area = document.querySelector('textarea')!;
		expect(area.value).toBe('a\nb');
		area.value = 'b\n\nc\nb';
		area.dispatchEvent(new Event('input'));
		expect(editor.value).toEqual(['b', 'c']);
		editor.button.click();
		expect(document.querySelectorAll('[data-part="text"]')).toHaveLength(2);
	});
});
