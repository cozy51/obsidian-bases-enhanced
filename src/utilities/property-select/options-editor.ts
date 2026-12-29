import { setIcon } from 'obsidian';
import { t } from '../../i18n';
import { parseOptions, uniqueOptions } from './definitions';

/** Edits the options one by one (add, change, move, delete) or as text with one option per line. */
export class OptionsEditor {
	private options: string[];
	private bulk = false;
	private text = '';
	/** Typed in the field for a new option, but not added yet. It counts too when the form is saved. */
	private pending = '';
	private readonly body: HTMLElement;
	private readonly message: HTMLElement;
	private readonly modeButton: HTMLButtonElement;

	constructor(private readonly container: HTMLElement, options: readonly string[]) {
		this.options = [...options];
		container.classList.add('be-options');
		this.body = container.createDiv('be-options__body');
		this.message = container.createDiv({ cls: 'be-options__message', attr: { 'aria-live': 'polite' } });
		this.modeButton = createEl('button', { attr: { type: 'button' } });
		this.modeButton.addEventListener('click', () => {
			if (this.bulk) this.leaveBulk();
			else {
				this.text = this.value.join('\n');
				this.pending = '';
				this.bulk = true;
			}
			this.render();
		});
		this.render();
	}

	/** Goes where the form has its buttons. */
	get button(): HTMLButtonElement {
		return this.modeButton;
	}

	get value(): string[] {
		return this.bulk ? parseOptions(this.text) : uniqueOptions([...this.options, this.pending]);
	}

	/** Adds the options that are not there yet, and tells how many. */
	add(options: readonly string[]): number {
		const before = this.value;
		const after = uniqueOptions([...before, ...options]);
		this.options = after;
		this.pending = '';
		this.text = after.join('\n');
		this.render();
		return after.length - before.length;
	}

	say(text: string): void {
		this.message.setText(text);
	}

	private leaveBulk(): void {
		const lines = this.text.split(/\r?\n/u).filter((line) => line.trim()).length;
		this.options = parseOptions(this.text);
		this.bulk = false;
		const removed = lines - this.options.length;
		this.say(removed ? t('select.duplicatesRemoved', { count: removed }) : '');
	}

	private render(focus?: { index: number; part: string }): void {
		this.body.empty();
		this.modeButton.setText(this.bulk ? t('select.editList') : t('select.editText'));
		if (this.bulk) {
			const area = this.body.createEl('textarea', {
				cls: 'be-options__text',
				attr: { rows: '10', 'aria-label': t('select.options'), placeholder: t('select.textPlaceholder'), spellcheck: 'false' },
			});
			area.value = this.text;
			area.addEventListener('input', () => { this.text = area.value; });
			area.focus();
			return;
		}
		this.options.forEach((option, index) => this.renderRow(option, index));
		const row = this.body.createDiv('be-options__row');
		const input = row.createEl('input', { type: 'text', placeholder: t('select.addOption'), attr: { 'aria-label': t('select.addOption'), 'data-part': 'add' } });
		input.value = this.pending;
		input.addEventListener('input', () => { this.pending = input.value; });
		const add = () => {
			const text = input.value.trim();
			if (!text) return;
			if (this.options.includes(text)) {
				this.say(t('select.duplicate', { value: text }));
				// Otherwise it would come back when the option that is there is deleted.
				input.value = '';
				this.pending = '';
				return;
			}
			this.options.push(text);
			this.pending = '';
			this.say('');
			this.render({ index: this.options.length, part: 'add' });
		};
		input.addEventListener('keydown', (event) => {
			if (event.key !== 'Enter' || event.isComposing) return;
			event.preventDefault();
			add();
		});
		this.iconButton(row, 'plus', t('select.addOption'), 'add-button', add);
		if (focus) this.body.children[focus.index]?.querySelector<HTMLElement>(`[data-part="${focus.part}"]`)?.focus();
	}

	private renderRow(option: string, index: number): void {
		const row = this.body.createDiv('be-options__row');
		const input = row.createEl('input', { type: 'text', attr: { 'aria-label': t('select.optionNumber', { number: index + 1 }), 'data-part': 'text' } });
		input.value = option;
		input.addEventListener('change', () => {
			const text = input.value.trim();
			if (!text || this.options.some((other, position) => position !== index && other === text)) {
				this.say(text ? t('select.duplicate', { value: text }) : '');
				input.value = this.options[index] ?? '';
				return;
			}
			this.options[index] = text;
			this.say('');
		});
		const move = (by: number, part: string) => {
			const target = index + by;
			const [moved] = this.options.splice(index, 1);
			if (moved !== undefined) this.options.splice(target, 0, moved);
			this.render({ index: target, part });
		};
		this.iconButton(row, 'arrow-up', t('select.moveUp', { value: option }), 'up', () => move(-1, 'up')).disabled = index === 0;
		this.iconButton(row, 'arrow-down', t('select.moveDown', { value: option }), 'down', () => move(1, 'down')).disabled = index === this.options.length - 1;
		this.iconButton(row, 'trash-2', t('select.deleteOption', { value: option }), 'delete', () => {
			this.options.splice(index, 1);
			this.render({ index, part: index < this.options.length ? 'delete' : 'add' });
		});
	}

	private iconButton(row: HTMLElement, icon: string, label: string, part: string, click: () => void): HTMLButtonElement {
		const button = row.createEl('button', { cls: 'clickable-icon', attr: { type: 'button', 'aria-label': label, 'data-part': part } });
		setIcon(button, icon);
		button.addEventListener('click', click);
		return button;
	}
}
