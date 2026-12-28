import { isEmptyValue } from '../../compatibility/column-kind';
import type { BaseEntry } from '../../compatibility/base-controller';

const MAX_SUGGESTIONS = 12;

/** What a column shows for a note, as text. Empty for a value that is missing or cannot be read. */
export function entryText(entry: BaseEntry, propertyId: string): string {
	return valueText(readValue(entry, propertyId));
}

/** Keeps the entries whose column contains the text. The list itself is changed. */
export function filterByColumn(entries: BaseEntry[], propertyId: string, query: string): void {
	const text = query.trim().toLocaleLowerCase();
	if (!text) return;
	let kept = 0;
	for (const entry of entries) {
		if (entryText(entry, propertyId).toLocaleLowerCase().includes(text)) entries[kept++] = entry;
	}
	entries.length = kept;
}

/** Every different value of a column. Each item of a list counts on its own. */
export function columnValues(entries: readonly BaseEntry[], propertyId: string): string[] {
	const values = new Map<string, string>();
	for (const entry of entries) {
		for (const text of itemTexts(readValue(entry, propertyId))) {
			const key = text.toLocaleLowerCase();
			if (!values.has(key)) values.set(key, text);
		}
	}
	return [...values.values()].sort(compare);
}

/** The values that contain the text, those that start with it first. */
export function suggest(values: readonly string[], query: string): string[] {
	const text = query.trim().toLocaleLowerCase();
	if (!text) return [];
	return values
		.filter((value) => value.toLocaleLowerCase().includes(text))
		.sort((left, right) => {
			const first = Number(right.toLocaleLowerCase().startsWith(text)) - Number(left.toLocaleLowerCase().startsWith(text));
			return first || compare(left, right);
		})
		.slice(0, MAX_SUGGESTIONS);
}

function compare(left: string, right: string): number {
	return left.localeCompare(right, undefined, { numeric: true, sensitivity: 'base' });
}

function readValue(entry: BaseEntry, propertyId: string): unknown {
	try {
		return entry.getValue?.(propertyId);
	} catch {
		return null;
	}
}

function valueText(value: unknown): string {
	if (value === null || value === undefined || isEmptyValue(value)) return '';
	return (value as { toString(): string }).toString();
}

function itemTexts(value: unknown): string[] {
	if (value === null || value === undefined || isEmptyValue(value)) return [];
	const list = listItems(value);
	const texts = list ? list.map(valueText) : textItems(valueText(value));
	return texts.map((text) => text.trim()).filter(Boolean);
}

function listItems(value: unknown): unknown[] | null {
	if (Array.isArray(value)) return value as unknown[];
	if (typeof value !== 'object' || value === null) return null;
	const list = value as { length?: unknown; get?: unknown; value?: unknown; values?: unknown; items?: unknown; data?: unknown };
	if (typeof list.length === 'function' && typeof list.get === 'function') {
		const length = Number((list as { length(): number }).length());
		return Array.from({ length: Number.isSafeInteger(length) && length > 0 ? length : 0 }, (_, index) =>
			(list as { get(index: number): unknown }).get(index));
	}
	for (const items of [list.value, list.values, list.items, list.data]) if (Array.isArray(items)) return items as unknown[];
	return null;
}

function textItems(text: string): string[] {
	const trimmed = text.trim();
	return trimmed.startsWith('[') && trimmed.endsWith(']') && !trimmed.startsWith('[[')
		? trimmed.slice(1, -1).split(',')
		: [trimmed];
}
