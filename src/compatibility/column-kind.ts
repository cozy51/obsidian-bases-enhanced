import type { App } from 'obsidian';
import { findNativeTableView } from './native-table-view';

export type ColumnKind = 'number' | 'text' | 'list' | 'other';

const WIDGET_KINDS: Record<string, ColumnKind> = {
	number: 'number',
	text: 'text',
	multitext: 'list',
	tags: 'list',
	aliases: 'list',
	checkbox: 'other',
	date: 'other',
	datetime: 'other',
};

/**
 * What a column holds. A note property has the type set in Obsidian; a formula or a file property,
 * and a property without a type, is judged by the first value in the result.
 */
export function columnKind(app: App, scope: HTMLElement, propertyId: string): ColumnKind {
	const entries = findNativeTableView(app, scope)?.data?.data;
	for (const entry of Array.isArray(entries) ? entries as Array<{ getValue?(id: string): unknown }> : []) {
		const kind = valueKind(readValue(entry, propertyId));
		if (kind) return kind;
	}
	if (propertyId.startsWith('note.')) return WIDGET_KINDS[propertyWidget(app, propertyId.slice('note.'.length))] ?? 'other';
	return 'other';
}

/** Obsidian's own empty value is an object whose text is "null". */
export function isEmptyValue(value: unknown): boolean {
	return typeof value === 'object' && value !== null && (value as { toString(): string }).toString() === 'null';
}

export function valueKind(value: unknown): ColumnKind | null {
	if (value === null || value === undefined) return null;
	if (typeof value === 'number') return 'number';
	if (typeof value === 'string') return value.trim() ? 'text' : null;
	if (typeof value !== 'object') return 'other';
	if (Array.isArray(value)) return 'list';
	const candidate = value as { length?: unknown; get?: unknown; data?: unknown; date?: unknown };
	if (typeof candidate.length === 'function' && typeof candidate.get === 'function') return 'list';
	if (typeof candidate.data === 'number') return 'number';
	if (typeof candidate.data === 'string') return candidate.data.trim() ? 'text' : null;
	return isEmptyValue(value) ? null : 'other';
}

function readValue(entry: { getValue?(id: string): unknown }, propertyId: string): unknown {
	try {
		return entry.getValue?.(propertyId);
	} catch {
		return null;
	}
}

interface PropertyTypes {
	getPropertyInfo?(name: string): { widget?: string; type?: string } | undefined;
	getAssignedWidget?(name: string): string | null;
	getAllProperties?(): Record<string, unknown>;
}

function propertyTypes(app: App): PropertyTypes {
	return (app as App & { metadataTypeManager?: PropertyTypes }).metadataTypeManager ?? {};
}

/** The type Obsidian has for a property, set by the user or taken from the notes. Empty when it is not known. */
export function propertyWidget(app: App, name: string): string {
	const info = propertyTypes(app).getPropertyInfo?.(name);
	return info?.widget ?? info?.type ?? '';
}

export function isListProperty(app: App, name: string): boolean {
	return WIDGET_KINDS[propertyWidget(app, name)] === 'list';
}

/** False for a property that has no type yet and is in no note. Obsidian calls such a property a text. */
export function isKnownProperty(app: App, name: string): boolean {
	const types = propertyTypes(app);
	const all = types.getAllProperties?.();
	return !all || name.toLowerCase() in all || Boolean(types.getAssignedWidget?.(name));
}
