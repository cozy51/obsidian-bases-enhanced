import type { App } from 'obsidian';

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
