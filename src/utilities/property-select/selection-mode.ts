import type { App, TFile } from 'obsidian';
import { isListProperty, propertyWidget } from '../../compatibility/column-kind';
import { sameProperty } from './definitions';
import { propertyKey, replaceItems, saveOpenEditors, textsOf, type ValueKind } from './values';

/** How many values a list property takes. It belongs to the property, not to a Base or a folder. */
export type SelectionMode = 'single' | 'multiple';

/** Only the properties with one value are kept, by name; every other property takes several. */
export type SelectionModes = Readonly<Record<string, SelectionMode>>;

/** A note that has more than one value for a property. */
export interface SeveralValues {
	file: TFile;
	values: string[];
	/** The property as it is in the note, for the backup: `values` is its text. */
	raw: unknown;
}

export function normalizeSelectionModes(raw: unknown): SelectionModes {
	if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return {};
	let modes: SelectionModes = {};
	for (const [name, mode] of Object.entries(raw as Record<string, unknown>)) if (name.trim() && mode === 'single') modes = withSelectionMode(modes, name.trim(), mode);
	return modes;
}

export function selectionModeOf(modes: SelectionModes, property: string): SelectionMode {
	return Object.keys(modes).some((name) => sameProperty(name, property)) ? 'single' : 'multiple';
}

export function withSelectionMode(modes: SelectionModes, property: string, mode: SelectionMode): SelectionModes {
	const others = Object.entries(modes).filter(([name]) => !sameProperty(name, property));
	return Object.fromEntries(mode === 'single' ? [...others, [property, mode]] : others);
}

/** The notes of the vault that a change to one value leaves with several. */
export function findSeveralValues(app: App, property: string): SeveralValues[] {
	const kind = listKind(app, property);
	return app.vault.getMarkdownFiles().flatMap((file) => {
		const frontmatter = app.metadataCache.getFileCache(file)?.frontmatter;
		const raw: unknown = frontmatter?.[propertyKey(frontmatter, property)];
		const values = textsOf(raw, kind);
		return values.length > 1 ? [{ file, values, raw }] : [];
	}).sort((left, right) => left.file.path.localeCompare(right.file.path, undefined, { numeric: true }));
}

/** Leaves one of the values in the note. False when the note has other values by now: then it stays as it is. */
export async function keepValue(app: App, { file, values }: Omit<SeveralValues, 'raw'>, property: string, keep: string): Promise<boolean> {
	const kind = listKind(app, property);
	let kept = false;
	await saveOpenEditors(app, file);
	await app.fileManager.processFrontMatter(file, (frontmatter: Record<string, unknown>) => {
		const key = propertyKey(frontmatter, property);
		const now = textsOf(frontmatter[key], kind);
		if (now.length !== values.length || now.some((value, index) => value !== values[index])) return;
		frontmatter[key] = replaceItems(frontmatter[key], keep, kind);
		kept = true;
	});
	return kept;
}

/** Whether the choice of one or several values means anything for the property. */
export function hasSelectionMode(app: App, modes: SelectionModes, property: string): boolean {
	return isListProperty(app, property) || selectionModeOf(modes, property) === 'single';
}

function listKind(app: App, property: string): ValueKind {
	return propertyWidget(app, property) === 'tags' ? 'tags' : 'list';
}
