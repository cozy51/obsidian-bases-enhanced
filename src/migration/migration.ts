import type { App, DataAdapter } from 'obsidian';
import { SettingsStore } from '../settings/settings-store';
import { isRecord, type EnhancedSettings } from '../settings/enhanced-settings';
import { mergeUtilities, mergeVisuals, UTILITIES_ID, VISUALS_ID, type SourceId } from './merge';

export type SourceState =
	| { id: SourceId; status: 'missing' }
	| { id: SourceId; status: 'unreadable' }
	| { id: SourceId; status: 'newer' }
	| { id: SourceId; status: 'found'; text: string; data: Record<string, unknown> };

export interface MigrationOutcome {
	id: SourceId;
	status: 'missing' | 'unreadable' | 'newer' | 'unchanged' | 'migrated';
	added: number;
}

export interface MigrationResult {
	outcomes: MigrationOutcome[];
	/** The folder of the backup, or null when nothing had to change. */
	backup: string | null;
}

export interface MigrationTarget {
	/** The plugin's folder, relative to the vault. */
	folder: string;
	/** What this plugin has saved now. */
	currentText(): string;
	visuals(): Record<string, unknown>;
	enhanced(): EnhancedSettings;
	save(visuals: Record<string, unknown> | null, enhanced: EnhancedSettings): Promise<void>;
}

const SOURCES: readonly SourceId[] = [VISUALS_ID, UTILITIES_ID];

/**
 * Takes over the settings of the two plugins this one combines. Their files are only read: they are
 * never changed or deleted. What a Base file holds needs no migration, as both use the same keys.
 */
export class Migration {
	constructor(private readonly app: App, private readonly target: MigrationTarget) {}

	async detect(): Promise<SourceState[]> {
		return Promise.all(SOURCES.map((id) => this.read(id)));
	}

	async run(now = new Date()): Promise<MigrationResult> {
		const sources = await this.detect();
		let visuals: Record<string, unknown> | null = null;
		let enhanced = this.target.enhanced();
		const outcomes: MigrationOutcome[] = [];
		const used: Array<Extract<SourceState, { status: 'found' }>> = [];
		for (const source of sources) {
			if (source.status !== 'found') {
				outcomes.push({ id: source.id, status: source.status, added: 0 });
				continue;
			}
			used.push(source);
			let added: number;
			if (source.id === VISUALS_ID) {
				// Read as this plugin reads its own settings, so that both sides have the same form.
				const settings = SettingsStore.persistenceSnapshot(
					SettingsStore.compactForPersistence(SettingsStore.normalize(source.data)),
				);
				const merged = mergeVisuals(this.target.visuals(), settings as unknown as Record<string, unknown>);
				added = merged.added;
				if (added) visuals = merged.value;
			} else {
				const merged = mergeUtilities(enhanced, source.data);
				added = merged.added;
				enhanced = merged.value;
			}
			outcomes.push({ id: source.id, status: added ? 'migrated' : 'unchanged', added });
		}
		const pending = used.filter((source) =>
			outcomes.some((outcome) => outcome.id === source.id && outcome.status === 'migrated') || !enhanced.migrations[source.id]);
		if (!pending.length) return { outcomes, backup: null };

		// Nothing is saved unless the backup could be written.
		const backup = await this.backup(used, now);
		enhanced = {
			...enhanced,
			migrations: {
				...enhanced.migrations,
				...Object.fromEntries(pending.map((source) => [source.id, { at: now.toISOString(), backup }])),
			},
		};
		await this.target.save(visuals, enhanced);
		return { outcomes, backup };
	}

	private async read(id: SourceId): Promise<SourceState> {
		const path = `${this.app.vault.configDir}/plugins/${id}/data.json`;
		const { adapter } = this.app.vault;
		if (!await adapter.exists(path)) return { id, status: 'missing' };
		try {
			const text = await adapter.read(path);
			const data: unknown = JSON.parse(text);
			if (!isRecord(data)) return { id, status: 'unreadable' };
			if (id === VISUALS_ID && SettingsStore.futureVersion(data)) return { id, status: 'newer' };
			return { id, status: 'found', text, data };
		} catch {
			return { id, status: 'unreadable' };
		}
	}

	private async backup(sources: Array<{ id: SourceId; text: string }>, now: Date): Promise<string> {
		const { adapter } = this.app.vault;
		const root = `${this.target.folder}/backups`;
		const stamp = now.toISOString().replace(/[:.]/g, '-');
		await ensureFolder(adapter, root);
		let folder = `${root}/${stamp}`;
		for (let count = 2; await adapter.exists(folder); count += 1) folder = `${root}/${stamp}-${count}`;
		await adapter.mkdir(folder);
		for (const source of sources) await adapter.write(`${folder}/${source.id}.json`, source.text);
		await adapter.write(`${folder}/bases-enhanced.json`, this.target.currentText());
		return folder;
	}
}

async function ensureFolder(adapter: DataAdapter, path: string): Promise<void> {
	if (!await adapter.exists(path)) await adapter.mkdir(path);
}
