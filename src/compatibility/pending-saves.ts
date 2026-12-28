import { equalValues } from '@gabrielbacha/bases-contract';
import { parseYaml, type App, type TFile } from 'obsidian';
import { baseLeaves, findController, leafElement } from './base-controller';

const CHECK_MS = 100;
/** Longer than the second Obsidian waits before it saves an embedded Base. */
const LIMIT_MS = 2500;

interface FileViewInternals {
	file?: TFile | null;
	dirty?: boolean;
	save?(): Promise<void>;
}

/**
 * Obsidian saves a changed Base (a column width, a sort, this plugin's layout) a second or two after
 * the change. Writing to the file in that time would lose one of the two changes: the file is read
 * without the waiting one, and the view is then loaded from it. So the waiting ones are saved first.
 */
export async function savePendingBaseChanges(app: App, file: TFile): Promise<void> {
	const embedded = new Set<{ toString(): string }>();
	for (const leaf of baseLeaves(app)) {
		const view = leaf.view as unknown as FileViewInternals;
		if (view.file?.path === file.path) {
			if (view.dirty && typeof view.save === 'function') await view.save();
			continue;
		}
		for (const root of leafElement(leaf)?.querySelectorAll<HTMLElement>('.bases-embed .bases-view') ?? []) {
			const query = findController(app, root)?.query as { file?: TFile; toString(): string } | null | undefined;
			if (query?.file?.path === file.path) embedded.add(query);
		}
	}
	// An embedded Base has no save of its own to call. It is saved once the file holds what it shows.
	for (const query of embedded) {
		for (let waited = 0; waited < LIMIT_MS; waited += CHECK_MS) {
			if (sameYaml(await app.vault.read(file), query.toString())) break;
			await new Promise((resolve) => window.setTimeout(resolve, CHECK_MS));
		}
	}
}

function sameYaml(first: string, second: string): boolean {
	if (first === second) return true;
	try {
		return equalValues(parseYaml(first), parseYaml(second));
	} catch {
		return false;
	}
}
