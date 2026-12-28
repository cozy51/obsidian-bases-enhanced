import type { DataAdapter } from 'obsidian';

/** Writes `files` (name → text) to a new folder in the plugin's `backups` folder, and returns its path. */
export async function writeBackup(
	adapter: DataAdapter,
	pluginFolder: string,
	now: Date,
	files: ReadonlyArray<readonly [name: string, text: string]>,
): Promise<string> {
	const root = `${pluginFolder}/backups`;
	const stamp = now.toISOString().replace(/[:.]/g, '-');
	await ensureFolder(adapter, root);
	let folder = `${root}/${stamp}`;
	for (let count = 2; await adapter.exists(folder); count += 1) folder = `${root}/${stamp}-${count}`;
	await adapter.mkdir(folder);
	for (const [name, text] of files) {
		const parts = name.split('/').slice(0, -1);
		for (let depth = 1; depth <= parts.length; depth += 1) await ensureFolder(adapter, `${folder}/${parts.slice(0, depth).join('/')}`);
		await adapter.write(`${folder}/${name}`, text);
	}
	return folder;
}

async function ensureFolder(adapter: DataAdapter, path: string): Promise<void> {
	if (!await adapter.exists(path)) await adapter.mkdir(path);
}
