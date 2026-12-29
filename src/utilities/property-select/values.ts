import { TextFileView, type App, type TFile } from 'obsidian';
import { isKnownProperty, propertyWidget } from '../../compatibility/column-kind';
import { appliesTo, sameProperty, type SelectDefinition } from './definitions';

export type ValueKind = 'text' | 'number' | 'checkbox' | 'list' | 'tags';

/** The value a note has now, and the form a new value must have. */
export interface CurrentValue {
	kind: ValueKind;
	/** Whether the type set in Obsidian allows nothing else. */
	strict: boolean;
	raw: unknown;
	/** The value as text, or each item of a list. Empty when the note has no value. */
	texts: string[];
}

/** A table that can take a change back with its own undo. */
export interface PropertyWriter {
	updateProperty?(file: TFile, name: string, value: unknown): Promise<void> | void;
}

export function readValue(app: App, file: TFile, definition: SelectDefinition): CurrentValue {
	const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
	const raw: unknown = frontmatter ? frontmatter[propertyKey(frontmatter, definition.property)] : undefined;
	const widget = isKnownProperty(app, definition.property) ? propertyWidget(app, definition.property) : '';
	const kind = kindOf(widget, raw, definition.options);
	return { kind, strict: widget === kind, raw, texts: textsOf(raw, kind) };
}

/** The kind to save: what the note holds counts first, then the type set in Obsidian. */
export function kindOf(widget: string, raw: unknown, options: readonly string[]): ValueKind {
	if (widget === 'tags') return 'tags';
	if (Array.isArray(raw) || widget === 'multitext' || widget === 'aliases') return 'list';
	if (typeof raw === 'number' || widget === 'number') return 'number';
	if (typeof raw === 'boolean' || widget === 'checkbox') return 'checkbox';
	// A property no note uses yet has no type of its own.
	if (!widget && isEmpty(raw) && options.length && options.every((option) => String(Number(option)) === option)) return 'number';
	return 'text';
}

export function textsOf(raw: unknown, kind: ValueKind): string[] {
	if (isEmpty(raw)) return [];
	if (kind === 'tags' && typeof raw === 'string') return raw.split(/[\s,]+/u).filter(Boolean);
	const items: unknown[] = Array.isArray(raw) ? raw as unknown[] : [raw];
	return items.filter((item) => !isEmpty(item)).map(itemText);
}

/** Whether two texts stand for the same value: `5` and `5.0` as numbers, `a` and `#a` as tags. */
export function sameValue(left: string, right: string, kind: ValueKind): boolean {
	if (left === right) return true;
	if (kind === 'number') return isNumber(left) && isNumber(right) && Number(left) === Number(right);
	if (kind === 'tags') return left.replace(/^#/u, '') === right.replace(/^#/u, '');
	return false;
}

/** The value to save for a chosen text. `undefined` when the property's type cannot hold it. */
export function toStored(text: string, { kind, strict }: Pick<CurrentValue, 'kind' | 'strict'>): string | number | boolean | undefined {
	if (kind === 'number' && isNumber(text)) return Number(text);
	if (kind === 'checkbox' && (text === 'true' || text === 'false')) return text === 'true';
	return strict && (kind === 'number' || kind === 'checkbox') ? undefined : text;
}

/** Adds the item to a list, or takes it out. The other items stay as they are in the note. */
export function toggleItem(raw: unknown, text: string, kind: ValueKind): unknown[] {
	const items = itemsOf(raw, kind);
	const kept = items.filter((item) => !sameValue(itemText(item), text, kind));
	if (kept.length < items.length) return kept;
	return [...items, newItem(items, text)];
}

/** The list with this item alone. An item the note has already stays in its form. */
export function replaceItems(raw: unknown, text: string, kind: ValueKind): unknown[] {
	const items = itemsOf(raw, kind);
	return [items.find((item) => sameValue(itemText(item), text, kind)) ?? newItem(items, text)];
}

/**
 * Saves the value in the note's properties. `null` leaves the property without a value. A table
 * saves it itself when it can, so that its undo works; both ways only touch this one property.
 */
export async function saveValue(
	app: App,
	file: TFile,
	property: string,
	value: unknown,
	table?: PropertyWriter | null,
): Promise<void> {
	const stored = Array.isArray(value) && !value.length ? null : value;
	await saveOpenEditors(app, file);
	if (typeof table?.updateProperty === 'function') {
		await table.updateProperty(file, property, stored);
		return;
	}
	await app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
		const key = propertyKey(frontmatter, property);
		if (stored === null && !(key in frontmatter)) return;
		frontmatter[key] = stored;
	});
}

/** The different values notes have for a property, for the notes the definition is for. */
export function collectValues(app: App, definition: Pick<SelectDefinition, 'property' | 'folder' | 'subfolders'>): string[] {
	const kind: ValueKind = propertyWidget(app, definition.property) === 'tags' ? 'tags' : 'text';
	const values = new Set<string>();
	for (const file of app.vault.getMarkdownFiles()) {
		if (!appliesTo(definition, file.path)) continue;
		const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
		if (!frontmatter) continue;
		for (const text of textsOf(frontmatter[propertyKey(frontmatter, definition.property)], kind)) {
			// An option is one line.
			if (text.trim() && !/[\r\n]/u.test(text)) values.add(text.trim());
		}
	}
	return [...values].sort((left, right) => left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' }));
}

/** Every property name the notes use. */
export function propertyNames(app: App): string[] {
	const names = new Map<string, string>();
	for (const file of app.vault.getMarkdownFiles()) {
		for (const name of Object.keys(app.metadataCache.getFileCache(file)?.frontmatter ?? {})) {
			const key = name.toLowerCase();
			if (key !== 'position' && !names.has(key)) names.set(key, name);
		}
	}
	return [...names.values()].sort((left, right) => left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' }));
}

export function propertyKey(frontmatter: Record<string, unknown>, property: string): string {
	if (Object.prototype.hasOwnProperty.call(frontmatter, property)) return property;
	return Object.keys(frontmatter).find((key) => sameProperty(key, property)) ?? property;
}

/** What is still being typed in an open editor of the note goes to the file first. */
export async function saveOpenEditors(app: App, file: TFile): Promise<void> {
	for (const leaf of app.workspace.getLeavesOfType('markdown')) {
		if (leaf.view instanceof TextFileView && leaf.view.file === file) await leaf.view.save();
	}
}

function itemsOf(raw: unknown, kind: ValueKind): unknown[] {
	return Array.isArray(raw) ? (raw as unknown[]).filter((item) => !isEmpty(item)) : textsOf(raw, kind);
}

/** A list of numbers stays one. */
function newItem(items: readonly unknown[], text: string): string | number {
	return items.length > 0 && items.every((item) => typeof item === 'number') && isNumber(text) ? Number(text) : text;
}

function itemText(item: unknown): string {
	return typeof item === 'string' ? item : JSON.stringify(item) ?? '';
}

function isEmpty(value: unknown): boolean {
	return value === null || value === undefined || value === '';
}

function isNumber(text: string): boolean {
	return text.trim() !== '' && Number.isFinite(Number(text));
}
