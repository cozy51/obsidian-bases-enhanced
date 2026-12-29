import { FileView, Notice, TFile, type App, type EventRef } from 'obsidian';
import { findController } from '../../compatibility/base-controller';
import { t } from '../../i18n';
import type { EnhancedSettingsStore } from '../../settings/enhanced-settings';
import { resolveFileFromNameCell } from '../../visuals/inline-editing/file-rename';
import { createDefinition, resolveDefinition, sameProperty, uniqueOptions, type SelectDefinition } from './definitions';
import { SelectMenu } from './select-menu';
import { selectionModeOf } from './selection-mode';
import { collectValues, readValue, replaceItems, saveValue, textsOf, toggleItem, toStored, type PropertyWriter, type ValueKind } from './values';

const CELL_SELECTOR = '.bases-tbody .bases-td[data-property]';
const PROPERTY_SELECTOR = '.metadata-property';
const PROPERTY_VALUE_SELECTOR = '.metadata-property-value';
const PROPERTY_KEY_SELECTOR = '.metadata-property-key-input';
/** What these places show is not the file of the pane they are in. */
const FOREIGN_SELECTOR = '.markdown-embed, .hover-popover, .canvas-node, .modal-container';
/** What a click opens or removes stays with Obsidian; the last one marks a web address under the pointer. */
const NATIVE_SELECTOR = 'a, .internal-link, .external-link, .multi-select-pill-remove-button, .bpc-text-url-hover';
const EDITABLE_SELECTOR = 'input, textarea, [contenteditable]';
const NOTE_PREFIX = 'note.';

interface TableView extends PropertyWriter {
	rows?: Array<{ el?: HTMLElement; entry?: { file?: unknown } }>;
}

interface Target {
	/** The cell or the value in a note's properties. */
	element: HTMLElement;
	file: TFile;
	definition: SelectDefinition;
	table: TableView | null;
	/** What has the focus after the list is closed: Obsidian's arrow keys go on from there. */
	home: HTMLElement | null;
}

/**
 * Offers the choices of a property where Obsidian would start to edit its value: in the tables of
 * Bases and in the properties of a note.
 *
 * Nothing is added to a cell or watched in the page. The events are taken at the document, and only
 * when one is on a property with choices is Obsidian's own editing replaced by the list. Without
 * these listeners, everything is Obsidian's own again.
 */
export class PropertySelect {
	private readonly documents = new Map<Document, AbortController>();
	private readonly menu = new SelectMenu();
	private registered = false;
	private started = false;
	private pressed: HTMLElement | null = null;
	/** The cell whose list the current press has just closed: that press must not open it again. */
	private closedBy: HTMLElement | null = null;
	/** Each change of a note waits for the one before. */
	private saving: Promise<void> = Promise.resolve();

	constructor(private readonly app: App, private readonly store: EnhancedSettingsStore) {}

	start(registerEvent: (eventRef: EventRef) => void): void {
		if (this.started) return;
		this.started = true;
		this.attach(window.document);
		this.app.workspace.iterateAllLeaves((leaf) => this.attach(leaf.view.containerEl.ownerDocument));
		if (this.registered) return;
		// These stay with the plugin; while the feature is off they do nothing.
		this.registered = true;
		registerEvent(this.app.workspace.on('window-open', (_, win) => {
			if (this.started) this.attach(win.document);
		}));
		registerEvent(this.app.workspace.on('window-close', (_, win) => this.detach(win.document)));
	}

	stop(): void {
		if (!this.started) return;
		this.started = false;
		this.menu.close();
		for (const doc of [...this.documents.keys()]) this.detach(doc);
		this.pressed = null;
		this.closedBy = null;
	}

	private attach(doc: Document): void {
		if (this.documents.has(doc)) return;
		const listeners = new AbortController();
		this.documents.set(doc, listeners);
		const capture = { capture: true, signal: listeners.signal };
		doc.addEventListener('pointerdown', (event) => {
			const { anchor } = this.menu;
			this.closedBy = anchor?.contains(event.target as Node) ? anchor : null;
		}, capture);
		doc.addEventListener('mousedown', (event) => this.onMouseDown(event), capture);
		doc.addEventListener('click', (event) => this.onClick(event), capture);
		doc.addEventListener('dblclick', (event) => this.onDoubleClick(event), capture);
		doc.addEventListener('focusin', (event) => this.onFocusIn(event), capture);
	}

	private detach(doc: Document): void {
		if (this.menu.anchor?.ownerDocument === doc) this.menu.close();
		this.documents.get(doc)?.abort();
		this.documents.delete(doc);
	}

	private onMouseDown(event: MouseEvent): void {
		this.pressed = null;
		if (!isPlainClick(event)) return;
		const target = this.targetOf(event.target);
		if (!target) return;
		// The value does not get a cursor. Obsidian still selects the cell on `pointerdown`.
		event.preventDefault();
		this.pressed = target.element;
	}

	private onClick(event: MouseEvent): void {
		const { pressed, closedBy } = this;
		this.pressed = null;
		this.closedBy = null;
		if (!isPlainClick(event)) return;
		const target = this.targetOf(event.target);
		// `detail` is 0 for a click that is not made with a pointer.
		if (!target || (event.detail !== 0 && pressed !== target.element)) return;
		stop(event);
		if (closedBy !== target.element) this.open(target);
	}

	private onDoubleClick(event: MouseEvent): void {
		if (isPlainClick(event) && this.targetOf(event.target)) stop(event);
	}

	/** Obsidian starts to edit a value from the keyboard: Enter on a cell, Tab after a property's name. */
	private onFocusIn(event: FocusEvent): void {
		const editable = elementOf(event.target)?.closest<HTMLElement>(EDITABLE_SELECTOR);
		const target = editable ? this.targetOf(editable) : null;
		if (!editable || !target) return;
		// Obsidian finishes what it does on this event first.
		target.element.win.setTimeout(() => {
			if (this.started && editable.isConnected && editable.ownerDocument.activeElement === editable) this.open(target);
		}, 0);
	}

	private targetOf(eventTarget: EventTarget | null): Target | null {
		const { selectProperties, selectionModes } = this.store.settings;
		const element = selectProperties.length || Object.keys(selectionModes).length ? elementOf(eventTarget) : null;
		if (!element || element.closest(NATIVE_SELECTOR)) return null;
		const cell = element.closest<HTMLElement>(CELL_SELECTOR);
		return cell ? this.cellTarget(cell) : this.propertyTarget(element);
	}

	private cellTarget(cell: HTMLElement): Target | null {
		const id = cell.dataset.property ?? '';
		if (!id.startsWith(NOTE_PREFIX)) return null;
		const property = id.slice(NOTE_PREFIX.length);
		const root = cell.closest<HTMLElement>('.bases-view');
		const row = cell.closest<HTMLElement>('.bases-tr');
		if (!root || !row || !this.hasDefinition(property)) return null;
		const table = (findController(this.app, root)?.view ?? null) as TableView | null;
		const shown = table?.rows?.find?.((candidate) => candidate.el === row)?.entry?.file;
		const nameCell = row.querySelector<HTMLElement>('.bases-td[data-property="file.name"]');
		const file = shown instanceof TFile ? shown : nameCell ? resolveFileFromNameCell(this.app, root, nameCell) : null;
		const home = root.querySelector<HTMLElement>('.bases-table-container[tabindex]');
		return file ? this.target(cell, file, property, table, home) : null;
	}

	private propertyTarget(element: Element): Target | null {
		const value = element.closest<HTMLElement>(PROPERTY_VALUE_SELECTOR);
		const row = value?.closest<HTMLElement>(PROPERTY_SELECTOR);
		const property = row?.querySelector<HTMLInputElement>(PROPERTY_KEY_SELECTOR)?.value.trim();
		if (!value || !row || !property || row.closest(FOREIGN_SELECTOR) || !this.hasDefinition(property)) return null;
		const file = this.fileOfPane(row);
		const target = file ? this.target(value, file, property, null, row) : null;
		return target?.definition.inProperties ? target : null;
	}

	private hasDefinition(property: string): boolean {
		return this.isSingle(property) || this.store.settings.selectProperties.some((definition) => sameProperty(definition.property, property));
	}

	private isSingle(property: string): boolean {
		return selectionModeOf(this.store.settings.selectionModes, property) === 'single';
	}

	private target(element: HTMLElement, file: TFile, property: string, table: TableView | null, home: HTMLElement | null): Target | null {
		if (file.extension !== 'md') return null;
		const definition = resolveDefinition(this.store.settings.selectProperties, property, file.path);
		if (definition) {
			return definition.options.length || definition.allowOther
				? { element, file, definition: { ...definition, property }, table, home }
				: null;
		}
		// Obsidian's own editing of a list would add a second value.
		const plain = createDefinition({ property, allowOther: true, auto: true });
		return this.isSingle(property) && isList(readValue(this.app, file, plain).kind)
			? { element, file, definition: plain, table, home }
			: null;
	}

	/** The note whose properties a pane shows: an open note, or the note the properties pane follows. */
	private fileOfPane(element: HTMLElement): TFile | null {
		let file: TFile | null = null;
		this.app.workspace.iterateAllLeaves((leaf) => {
			if (leaf.view instanceof FileView && leaf.view.containerEl.contains(element)) file = leaf.view.file;
		});
		return file;
	}

	private open({ element, file, definition, table, home }: Target): void {
		const value = readValue(this.app, file, definition);
		const { kind } = value;
		let { raw } = value;
		const single = isList(kind) && this.isSingle(definition.property);
		// Choices the user did not set up grow with the values in the notes.
		const options = definition.auto ? uniqueOptions([...definition.options, ...collectValues(this.app, definition)]) : definition.options;
		// The old value and a new one can be chosen again after they are in no note.
		const remember = (text: string | null) => {
			if (!single) return;
			if (definition.auto) this.store.rememberOptions(definition, text === null ? options : uniqueOptions([...options, text]));
			else if (text !== null && !options.includes(text) && !value.texts.includes(text)) this.store.addSelectOption(definition.id, text);
		};
		const save = (next: unknown) => {
			this.saving = this.saving
				.then(() => saveValue(this.app, file, definition.property, next, table))
				.catch((error: unknown) => {
					console.error('Bases Enhanced: the property was not saved.', error);
					new Notice(t('select.notSaved', { name: definition.property, file: file.basename }));
				});
		};
		this.menu.open({
			anchor: element,
			name: definition.property,
			options,
			current: value.texts,
			kind,
			single,
			allowOther: definition.allowOther,
			allowEmpty: definition.allowEmpty,
			onChoose: (text) => {
				if (text === null) {
					remember(null);
					save(null);
					return;
				}
				if (!isList(kind)) {
					const stored = toStored(text, value);
					if (stored === undefined) new Notice(t('select.wrongType', { name: definition.property, value: text }));
					else save(stored);
					return;
				}
				if (single) {
					remember(text);
					save(replaceItems(raw, text, kind));
					return;
				}
				const items = toggleItem(raw, text, kind);
				if (!items.length && !definition.allowEmpty) {
					new Notice(t('select.needsValue', { name: definition.property }));
					return;
				}
				raw = items;
				save(items);
				return textsOf(items, kind);
			},
			onReturn: () => {
				if (home?.isConnected) home.focus({ preventScroll: true });
			},
		});
	}
}

function isList(kind: ValueKind): boolean {
	return kind === 'list' || kind === 'tags';
}

function isPlainClick(event: MouseEvent): boolean {
	return event.button === 0 && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey;
}

function stop(event: Event): void {
	event.preventDefault();
	event.stopPropagation();
	event.stopImmediatePropagation();
}

function elementOf(target: EventTarget | null): Element | null {
	const node = target as Node | null;
	if (typeof node?.nodeType !== 'number') return null;
	return node.nodeType === 1 ? node as Element : node.parentElement;
}
