/** The choices of one property, for the whole vault or for the notes of a folder. */
export interface SelectDefinition {
	id: string;
	/** The property's name as it is in the notes, without `note.`. */
	property: string;
	/** `null` is the whole vault; otherwise a folder path, `/` for the vault's top folder. */
	folder: string | null;
	/** Whether the folders inside `folder` count too. */
	subfolders: boolean;
	options: string[];
	/** Whether a value that is not in `options` can be typed. */
	allowOther: boolean;
	allowEmpty: boolean;
	/** Whether it also works in the properties of a note, not only in Bases. */
	inProperties: boolean;
	/**
	 * Made when the property was set to a single value, so that a value no note uses any more can
	 * still be chosen. It goes when the property takes several values again; editing makes it the user's.
	 */
	auto?: boolean;
}

export const ROOT_FOLDER = '/';

export function createDefinition(change: Partial<SelectDefinition> = {}): SelectDefinition {
	return {
		id: newId(),
		property: '',
		folder: null,
		subfolders: true,
		options: [],
		allowOther: false,
		allowEmpty: true,
		inProperties: true,
		...change,
	};
}

/** Reads what data.json holds. An entry that cannot be used is left out. */
export function normalizeDefinitions(raw: unknown): SelectDefinition[] {
	if (!Array.isArray(raw)) return [];
	const definitions: SelectDefinition[] = [];
	const ids = new Set<string>();
	for (const entry of raw as unknown[]) {
		if (typeof entry !== 'object' || entry === null) continue;
		const source = entry as Record<string, unknown>;
		if (typeof source.property !== 'string' || !source.property.trim()) continue;
		const id = typeof source.id === 'string' && source.id && !ids.has(source.id) ? source.id : newId();
		ids.add(id);
		definitions.push({
			id,
			property: source.property.trim(),
			folder: typeof source.folder === 'string' ? normalizeFolder(source.folder) : null,
			subfolders: source.subfolders !== false,
			options: uniqueOptions(Array.isArray(source.options)
				? (source.options as unknown[]).filter((option) => typeof option === 'string' || typeof option === 'number').map(String)
				: []),
			allowOther: source.allowOther === true,
			allowEmpty: source.allowEmpty !== false,
			inProperties: source.inProperties !== false,
			...(source.auto === true ? { auto: true } : {}),
		});
	}
	return definitions;
}

/** The options without empty ones and repeats, in their order. */
export function uniqueOptions(options: readonly string[]): string[] {
	return [...new Set(options.map((option) => option.trim()).filter(Boolean))];
}

/** One option for each line. */
export function parseOptions(text: string): string[] {
	return uniqueOptions(text.split(/\r?\n/u));
}

export function normalizeFolder(path: string): string {
	return path.trim().replaceAll('\\', '/').replace(/\/{2,}/gu, '/').replace(/^\/+|\/+$/gu, '') || ROOT_FOLDER;
}

/** Obsidian takes `Status` and `status` for the same property. */
export function sameProperty(left: string, right: string): boolean {
	return left.toLowerCase() === right.toLowerCase();
}

export function folderOf(filePath: string): string {
	const end = filePath.lastIndexOf('/');
	return end > 0 ? filePath.slice(0, end) : ROOT_FOLDER;
}

export function appliesTo(definition: Pick<SelectDefinition, 'folder' | 'subfolders'>, filePath: string): boolean {
	const { folder } = definition;
	if (folder === null) return true;
	if (folderOf(filePath) === folder) return true;
	return definition.subfolders && (folder === ROOT_FOLDER || filePath.startsWith(`${folder}/`));
}

/**
 * The definition for a property of one note. The deepest folder wins, and in the same folder the
 * one for that folder alone; the one for the whole vault is used when no folder fits.
 */
export function resolveDefinition(
	definitions: readonly SelectDefinition[],
	property: string,
	filePath: string,
): SelectDefinition | null {
	let best: SelectDefinition | null = null;
	for (const definition of definitions) {
		if (!sameProperty(definition.property, property) || !appliesTo(definition, filePath)) continue;
		if (!best || specificity(definition) > specificity(best)) best = definition;
	}
	return best;
}

/** The definitions that are in use for a property in these notes, and whether a note has none. */
export function definitionsInUse(
	definitions: readonly SelectDefinition[],
	property: string,
	filePaths: Iterable<string>,
): { used: SelectDefinition[]; uncovered: boolean } {
	const candidates = definitions.filter((definition) => sameProperty(definition.property, property));
	const used = new Set<SelectDefinition>();
	const folders = new Set<string>();
	let uncovered = false;
	for (const path of filePaths) {
		const folder = folderOf(path);
		// Notes of the same folder always have the same definition.
		if (folders.has(folder)) continue;
		folders.add(folder);
		const definition = resolveDefinition(candidates, property, path);
		if (definition) used.add(definition);
		else uncovered = true;
	}
	if (!folders.size) return { used: candidates, uncovered: !candidates.length };
	return { used: candidates.filter((definition) => used.has(definition)), uncovered };
}

/** Another definition with the same property and the same place: only one of the two could be used. */
export function findDuplicate(definitions: readonly SelectDefinition[], definition: SelectDefinition): SelectDefinition | null {
	return definitions.find((other) => other.id !== definition.id && sameProperty(other.property, definition.property) &&
		other.folder === definition.folder &&
		(definition.folder === null || other.subfolders === definition.subfolders)) ?? null;
}

/** Follows a folder that was renamed or moved. Gives the same list when nothing had to change. */
export function renameFolder(definitions: readonly SelectDefinition[], oldPath: string, newPath: string): readonly SelectDefinition[] {
	let changed = false;
	const renamed = definitions.map((definition) => {
		const { folder } = definition;
		if (folder === null || (folder !== oldPath && !folder.startsWith(`${oldPath}/`))) return definition;
		changed = true;
		return { ...definition, folder: `${newPath}${folder.slice(oldPath.length)}` };
	});
	return changed ? renamed : definitions;
}

/** The deepest folder that holds all of the notes. */
export function commonFolder(filePaths: Iterable<string>): string {
	let common: string[] | null = null;
	for (const path of filePaths) {
		const parts = path.split('/').slice(0, -1);
		if (!common) {
			common = parts;
			continue;
		}
		const previous: string[] = common;
		const end = previous.findIndex((part, index) => part !== parts[index]);
		if (end >= 0) common = previous.slice(0, end);
	}
	return common?.join('/') || ROOT_FOLDER;
}

function specificity({ folder, subfolders }: SelectDefinition): number {
	if (folder === null) return -1;
	const depth = folder === ROOT_FOLDER ? 0 : folder.split('/').length;
	return depth * 2 + (subfolders ? 0 : 1);
}

function newId(): string {
	return `select-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
