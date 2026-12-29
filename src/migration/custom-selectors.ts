import type { App } from 'obsidian';
import { isRecord, type EnhancedSettings } from '../settings/enhanced-settings';
import {
	createDefinition,
	findDuplicate,
	uniqueOptions,
	type SelectDefinition,
} from '../utilities/property-select/definitions';
import { writeBackup } from './backup';
import { SELECTORS_ID } from './merge';

export interface FoundSelector {
	/** The property's full name. Custom Selectors puts `selector.` before a name typed in its settings. */
	name: string;
	options: string[];
	/** It gave new notes its first option, which this plugin does not do. */
	defaultFirst: boolean;
}

export type SelectorSource =
	| { status: 'missing' | 'unreadable' }
	| { status: 'found'; text: string; selectors: FoundSelector[] };

export interface SelectorTarget {
	folder: string;
	currentText(): string;
	enhanced(): EnhancedSettings;
	save(enhanced: EnhancedSettings): Promise<void>;
}

export type SelectorScope = Pick<SelectDefinition, 'folder' | 'subfolders' | 'inProperties'>;

export interface SelectorResult {
	added: number;
	/** Properties that have choices for the same place here already. Those are kept. */
	kept: number;
	backup: string | null;
}

/** Takes over the choices of Custom Selectors. Its files are only read, and no note is changed. */
export class SelectorMigration {
	constructor(private readonly app: App, private readonly target: SelectorTarget) {}

	async detect(): Promise<SelectorSource> {
		const { adapter, configDir } = this.app.vault;
		const path = `${configDir}/plugins/${SELECTORS_ID}/data.json`;
		if (!await adapter.exists(path)) return { status: 'missing' };
		try {
			const text = await adapter.read(path);
			const selectors = readSelectors(JSON.parse(text));
			return selectors ? { status: 'found', text, selectors } : { status: 'unreadable' };
		} catch {
			return { status: 'unreadable' };
		}
	}

	async run(names: readonly string[], scope: SelectorScope, now = new Date()): Promise<SelectorResult> {
		const source = await this.detect();
		if (source.status !== 'found') return { added: 0, kept: 0, backup: null };
		const enhanced = this.target.enhanced();
		const definitions = [...enhanced.selectProperties];
		let added = 0;
		let kept = 0;
		for (const { name, options } of source.selectors) {
			if (!names.includes(name)) continue;
			const definition = createDefinition({ property: name, options, ...scope });
			if (findDuplicate(definitions, definition)) kept += 1;
			else {
				definitions.push(definition);
				added += 1;
			}
		}
		if (!added) return { added, kept, backup: null };
		// Nothing is saved unless the backup could be written.
		const backup = await writeBackup(this.app.vault.adapter, this.target.folder, now, [
			[`${SELECTORS_ID}.json`, source.text],
			['bases-enhanced.json', this.target.currentText()],
		]);
		await this.target.save({
			...enhanced,
			selectProperties: definitions,
			migrations: { ...enhanced.migrations, [SELECTORS_ID]: { at: now.toISOString(), backup } },
		});
		return { added, kept, backup };
	}
}

/** `{ selectors: [{ name, options, defaultFirst }] }`. An entry without a name or options was not finished. */
export function readSelectors(data: unknown): FoundSelector[] | null {
	if (!isRecord(data)) return null;
	if (data.selectors === undefined) return [];
	if (!Array.isArray(data.selectors)) return null;
	const selectors: FoundSelector[] = [];
	for (const entry of data.selectors as unknown[]) {
		if (!isRecord(entry) || typeof entry.name !== 'string' || !Array.isArray(entry.options)) continue;
		const name = entry.name.trim();
		const options = uniqueOptions((entry.options as unknown[]).filter((option) => typeof option === 'string'));
		// Custom Selectors uses the first entry of a name.
		if (!name || name === 'selector.' || !options.length || selectors.some((other) => other.name === name)) continue;
		selectors.push({ name, options, defaultFirst: entry.defaultFirst === true });
	}
	return selectors;
}
