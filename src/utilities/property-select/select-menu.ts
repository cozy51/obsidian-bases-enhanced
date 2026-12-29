import { Platform, setIcon } from 'obsidian';
import { t } from '../../i18n';
import { sameValue, type ValueKind } from './values';

export interface SelectMenuRequest {
	anchor: HTMLElement;
	name: string;
	options: readonly string[];
	/** What the note holds now. A value that is not an option is shown too. */
	current: readonly string[];
	kind: ValueKind;
	/** Whether a list takes one value: a choice then replaces what is there and closes the menu. */
	single: boolean;
	allowOther: boolean;
	allowEmpty: boolean;
	/** `null` leaves the property empty. For a list of several values, each call adds or removes one item and gives the new items. */
	onChoose(text: string | null): readonly string[] | void;
	/** With the keyboard or a choice; not when another place was clicked. */
	onReturn(): void;
}

type Item =
	| { type: 'option' | 'other' | 'typed'; text: string }
	| { type: 'empty' };

const SCROLL_GRACE_MS = 800;
const GAP_PX = 2;
const MARGIN_PX = 8;
let nextId = 0;

/**
 * The list of choices. It is a panel of its own beside the cell: the cell keeps its content, size
 * and borders. Its parts have the class names of Obsidian's own suggestions, so a theme's colours fit.
 */
export class SelectMenu {
	private closeCurrent: ((reason: 'return' | 'leave') => void) | null = null;
	private anchorValue: HTMLElement | null = null;

	get anchor(): HTMLElement | null {
		return this.anchorValue;
	}

	close(): void {
		this.closeCurrent?.('leave');
	}

	open(request: SelectMenuRequest): void {
		this.close();
		const { anchor, kind } = request;
		const several = !request.single && (kind === 'list' || kind === 'tags');
		const doc = anchor.ownerDocument;
		const win = doc.defaultView ?? window;
		const id = `be-select-${nextId += 1}`;
		const same = (left: string, right: string) => sameValue(left, right, kind);
		let current = request.current;
		// Kept while the list is open, so that an item taken out by mistake can be put back.
		const others = current.filter((value) => !request.options.some((option) => same(option, value)));

		const panel = doc.body.createDiv('suggestion-container be-select-menu');
		const search = panel.createDiv('be-select-menu__search');
		const input = search.createEl('input', {
			type: 'text',
			placeholder: request.allowOther ? t('select.searchOrType') : t('select.search'),
			attr: {
				'aria-label': t('select.choose', { name: request.name }), role: 'combobox', 'aria-autocomplete': 'list',
				'aria-expanded': 'true', 'aria-controls': id, autocomplete: 'off', spellcheck: 'false',
			},
		});
		const list = panel.createDiv('suggestion be-select-menu__list');
		list.id = id;
		list.setAttribute('role', 'listbox');
		list.setAttribute('aria-label', request.name);
		if (several) list.setAttribute('aria-multiselectable', 'true');

		let items: Item[] = [];
		let active = -1;
		let choseAt = 0;
		const setActive = (index: number, scroll = true) => {
			active = index;
			[...list.children].forEach((element, position) => element.classList.toggle('is-selected', position === index));
			const element = list.children[index];
			if (element) {
				input.setAttribute('aria-activedescendant', element.id);
				if (scroll) element.scrollIntoView?.({ block: 'nearest' });
			} else input.removeAttribute('aria-activedescendant');
		};
		const isCurrent = (item: Item) => item.type === 'empty' ? !current.length : current.some((value) => same(value, item.text));
		const choose = (item: Item | undefined) => {
			if (!item) return;
			choseAt = Date.now();
			if (several && item.type !== 'empty') {
				current = request.onChoose(item.text) ?? current;
				if (item.type === 'typed' && !others.includes(item.text)) others.push(item.text);
				input.value = '';
				render(item.text);
				return;
			}
			// The value the note has already needs no saving.
			if (!isCurrent(item) || current.length > 1) request.onChoose(item.type === 'empty' ? null : item.text);
			finish('return');
		};
		const render = (focusText?: string) => {
			const query = fold(input.value.trim());
			const matches = (text: string) => !query || fold(text).includes(query);
			items = [
				...others.filter(matches).map((text) => ({ type: 'other' as const, text })),
				...request.options.filter(matches).map((text) => ({ type: 'option' as const, text })),
			];
			const typed = input.value.trim();
			if (request.allowOther && typed && ![...others, ...request.options].some((text) => same(text, typed))) items.push({ type: 'typed', text: typed });
			if (request.allowEmpty && !query) items.push({ type: 'empty' });
			list.replaceChildren();
			items.forEach((item, index) => {
				const element = list.createDiv('suggestion-item be-select-menu__item');
				element.id = `${id}-${index}`;
				element.setAttribute('role', 'option');
				const checked = isCurrent(item);
				element.setAttribute('aria-selected', String(checked));
				const mark = element.createSpan('be-select-menu__mark');
				if (checked) setIcon(mark, 'check');
				element.createSpan({ cls: 'be-select-menu__text', text: itemLabel(item) });
				if (item.type === 'other') element.createSpan({ cls: 'be-select-menu__note', text: t('select.notListed') });
				if (item.type === 'empty') element.classList.add('mod-empty');
				element.addEventListener('mousemove', () => {
					if (active !== index) setActive(index, false);
				});
				element.addEventListener('click', () => choose(item));
			});
			if (!items.length) list.createDiv({ cls: 'suggestion-empty be-select-menu__none', text: t('select.none') });
			const wanted = items.findIndex((item) => item.type !== 'empty' && (focusText === undefined
				? !query && isCurrent(item)
				: same(item.text, focusText)));
			setActive(items.length ? Math.max(0, wanted) : -1);
		};
		const place = () => {
			if (anchor.isConnected) placePanel(panel, anchor, win);
		};
		input.addEventListener('input', () => {
			render();
			place();
		});
		// Pressing on the panel must not take the focus from the search field.
		panel.addEventListener('mousedown', (event) => {
			if (event.target !== input) event.preventDefault();
		});

		const listeners = new AbortController();
		const { signal } = listeners;
		const capture = { capture: true, signal };
		doc.addEventListener('keydown', (event) => {
			// The keys that finish a conversion of Japanese text are not for the list.
			if (event.isComposing || event.key === 'Process') return;
			if (event.key === 'Escape' || event.key === 'Tab') finish('return');
			else if (event.key === 'Enter') choose(items[active]);
			else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && items.length) {
				setActive((active + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length);
			} else return;
			event.preventDefault();
			event.stopPropagation();
		}, capture);
		doc.addEventListener('pointerdown', (event) => {
			if (!panel.contains(event.target as Node)) finish('leave');
		}, capture);
		doc.addEventListener('scroll', (event) => {
			if (panel.contains(event.target as Node)) return;
			// A saved value can make the table draw itself again, which also counts as scrolling.
			if (Date.now() - choseAt < SCROLL_GRACE_MS) place();
			else finish('leave');
		}, capture);
		win.addEventListener('resize', () => finish('leave'), { signal });
		// Another part of Obsidian took the focus, such as the command palette.
		input.addEventListener('focusout', (event) => {
			if (event.relatedTarget && !panel.contains(event.relatedTarget as Node)) finish('leave');
		}, { signal });

		const finish = (reason: 'return' | 'leave') => {
			if (this.closeCurrent !== finish) return;
			this.closeCurrent = null;
			this.anchorValue = null;
			listeners.abort();
			panel.remove();
			if (reason === 'return') request.onReturn();
		};
		this.closeCurrent = finish;
		this.anchorValue = anchor;
		render();
		place();
		// On a phone or tablet the keyboard would cover the list; it opens on a tap on the field.
		if (Platform.isMobile) {
			(doc.activeElement as HTMLElement | null)?.blur?.();
			return;
		}
		input.focus({ preventScroll: true });
	}
}

function itemLabel(item: Item): string {
	if (item.type === 'empty') return t('select.empty');
	return item.type === 'typed' ? t('select.useTyped', { value: item.text }) : item.text;
}

/** Upper and lower case, and full and half width, are the same in a search. */
function fold(text: string): string {
	return text.normalize('NFKC').toLocaleLowerCase();
}

function placePanel(panel: HTMLElement, anchor: HTMLElement, win: Window): void {
	const cell = anchor.getBoundingClientRect();
	panel.style.minWidth = `${Math.min(Math.max(cell.width, 180), win.innerWidth - MARGIN_PX * 2)}px`;
	panel.style.removeProperty('max-height');
	const height = panel.getBoundingClientRect().height;
	const below = win.innerHeight - cell.bottom - GAP_PX - MARGIN_PX;
	const above = cell.top - GAP_PX - MARGIN_PX;
	const up = height > below && above > below;
	const space = Math.max(120, up ? above : below);
	panel.style.maxHeight = `min(300px, ${space}px)`;
	const size = panel.getBoundingClientRect();
	panel.style.left = `${Math.max(MARGIN_PX, Math.min(cell.left, win.innerWidth - size.width - MARGIN_PX))}px`;
	panel.style.top = `${Math.max(MARGIN_PX, up ? cell.top - GAP_PX - size.height : cell.bottom + GAP_PX)}px`;
}
