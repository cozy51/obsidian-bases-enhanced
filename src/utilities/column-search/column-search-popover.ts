import { setIcon } from 'obsidian';
import { t } from '../../i18n';
import { suggest } from './column-values';

export interface ColumnSearchRequest {
	header: HTMLElement;
	name: string;
	query: string;
	values: string[];
	sort: string | null;
	onSearch(query: string, immediate: boolean): void;
	/** Sorting stays one click away when a click on the heading opens the search. */
	onSort?(direction: 'ASC' | 'DESC' | 'NONE'): void;
}

let nextId = 0;

export class ColumnSearchPopover {
	private closeCurrent: (() => void) | null = null;

	get isOpen(): boolean {
		return this.closeCurrent !== null;
	}

	close(): void {
		this.closeCurrent?.();
	}

	open(request: ColumnSearchRequest): void {
		this.close();
		const { header } = request;
		const doc = header.ownerDocument;
		const win = doc.defaultView ?? window;
		const id = `be-column-search-${nextId += 1}`;
		const label = t('search.title', { name: request.name });
		const panel = doc.body.createDiv('be-search-popover');
		panel.setAttribute('role', 'dialog');
		panel.setAttribute('aria-label', label);

		const heading = panel.createDiv('be-search-popover__header');
		heading.createSpan({ cls: 'be-search-popover__title', text: label });
		if (request.onSort) this.addSort(heading, request);

		const row = panel.createDiv('be-search-popover__input');
		setIcon(row.createSpan('be-search-popover__icon'), 'search');
		const input = row.createEl('input', {
			type: 'search',
			placeholder: t('search.placeholder'),
			attr: { 'aria-label': label, role: 'combobox', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': id },
		});
		input.value = request.query;
		const clear = row.createEl('button', {
			cls: 'clickable-icon be-search-popover__clear',
			attr: { type: 'button', 'aria-label': t('search.clear') },
		});
		setIcon(clear, 'x');
		const list = panel.createDiv('be-search-popover__suggestions');
		list.id = id;
		list.setAttribute('role', 'listbox');

		let shown: string[] = [];
		let selected = -1;
		const select = (index: number) => {
			selected = index;
			[...list.children].forEach((option, position) => {
				option.classList.toggle('is-selected', position === index);
				option.setAttribute('aria-selected', String(position === index));
			});
			const option = list.children[index];
			if (option) {
				input.setAttribute('aria-activedescendant', option.id);
				option.scrollIntoView?.({ block: 'nearest' });
			} else input.removeAttribute('aria-activedescendant');
		};
		const choose = (value: string) => {
			request.onSearch(value, true);
			this.close();
		};
		const renderSuggestions = () => {
			shown = suggest(request.values, input.value);
			list.replaceChildren();
			shown.forEach((value, index) => {
				const option = list.createDiv({ cls: 'be-search-popover__suggestion', text: value });
				option.id = `${id}-${index}`;
				option.setAttribute('role', 'option');
				option.addEventListener('pointerdown', (event) => event.preventDefault());
				option.addEventListener('click', () => choose(value));
			});
			list.hidden = shown.length === 0;
			input.setAttribute('aria-expanded', String(shown.length > 0));
			select(shown.length ? 0 : -1);
		};
		input.addEventListener('input', () => {
			request.onSearch(input.value, false);
			renderSuggestions();
		});
		input.addEventListener('keydown', (event) => {
			if (event.isComposing) return;
			if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && shown.length) {
				event.preventDefault();
				select((selected + (event.key === 'ArrowDown' ? 1 : -1) + shown.length) % shown.length);
			} else if (event.key === 'Enter') {
				event.preventDefault();
				const value = shown[selected];
				if (value !== undefined) choose(value);
				else this.close();
			}
		});
		clear.addEventListener('click', () => {
			input.value = '';
			request.onSearch('', true);
			renderSuggestions();
			input.focus();
		});

		const outside = (event: Event) => {
			if (!panel.contains(event.target as Node)) this.close();
		};
		const escape = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || event.isComposing) return;
			event.preventDefault();
			event.stopPropagation();
			this.close();
		};
		// The press that opened the panel is still on its way to the document.
		const timer = win.setTimeout(() => doc.addEventListener('pointerdown', outside, true), 0);
		doc.addEventListener('keydown', escape, true);
		this.closeCurrent = () => {
			this.closeCurrent = null;
			win.clearTimeout(timer);
			doc.removeEventListener('pointerdown', outside, true);
			doc.removeEventListener('keydown', escape, true);
			panel.remove();
		};
		renderSuggestions();
		place(panel, header, win);
		input.focus();
		input.select();
	}

	private addSort(container: HTMLElement, request: ColumnSearchRequest): void {
		for (const [direction, icon, label] of [
			['ASC', 'arrow-up-narrow-wide', t('search.sortAscending')],
			['DESC', 'arrow-down-wide-narrow', t('search.sortDescending')],
		] as const) {
			const active = request.sort === direction;
			const button = container.createEl('button', {
				cls: 'clickable-icon be-search-popover__sort',
				attr: { type: 'button', 'aria-label': active ? t('search.sortOff') : label, 'aria-pressed': String(active) },
			});
			button.classList.toggle('is-active', active);
			setIcon(button, icon);
			button.addEventListener('click', () => {
				request.onSort?.(active ? 'NONE' : direction);
				this.close();
			});
		}
	}
}

function place(panel: HTMLElement, header: HTMLElement, win: Window): void {
	const margin = 8;
	const anchor = header.getBoundingClientRect();
	const size = panel.getBoundingClientRect();
	panel.style.left = `${Math.max(margin, Math.min(anchor.left, win.innerWidth - size.width - margin))}px`;
	panel.style.top = `${Math.max(margin, Math.min(anchor.bottom + 6, win.innerHeight - size.height - margin))}px`;
}
