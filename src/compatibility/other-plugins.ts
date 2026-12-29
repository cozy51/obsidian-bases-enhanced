import type { App, WorkspaceLeaf } from 'obsidian';

interface PluginRegistry {
	enabledPlugins?: Set<string>;
	disablePluginAndSave?(id: string): Promise<void>;
}

function registry(app: App): PluginRegistry {
	return (app as App & { plugins?: PluginRegistry }).plugins ?? {};
}

export function isPluginEnabled(app: App, id: string): boolean {
	return registry(app).enabledPlugins?.has(id) === true;
}

export function canDisablePlugins(app: App): boolean {
	return typeof registry(app).disablePluginAndSave === 'function';
}

export async function disablePlugin(app: App, id: string): Promise<void> {
	await registry(app).disablePluginAndSave?.(id);
}

const REDRAWN_TYPES = ['bases', 'markdown', 'file-properties'] as const;

/**
 * Has Obsidian draw its own views again. A plugin that was turned off can leave elements in them,
 * which go with the old view; nothing of another plugin is searched for or removed here.
 */
export async function redrawViews(app: App): Promise<void> {
	for (const type of REDRAWN_TYPES) {
		for (const leaf of app.workspace.getLeavesOfType(type)) {
			await (leaf as WorkspaceLeaf & { rebuildView?(): Promise<void> | void }).rebuildView?.();
		}
	}
}
