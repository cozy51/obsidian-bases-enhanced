import type { App, PluginManifest } from 'obsidian';
import { describe, expect, it, vi } from 'vitest';

vi.mock('obsidian', async (original) => ({
	...await original<typeof import('obsidian')>(),
	Plugin: class {
		loadData = vi.fn(async (): Promise<unknown> => null);
		saveData = vi.fn(async () => undefined);
	},
}));
vi.mock('../src/visuals/table-enhancer', () => ({ PillEnhancer: class {} }));
vi.mock('../src/settings/base-visual-store', () => ({ BaseVisualStoreRepository: class {} }));
vi.mock('../src/visuals/colors/color-popover', () => ({ ColorPopover: class {} }));
vi.mock('../src/visuals/pills/column-pill-popover', () => ({ ColumnPillPopover: class {} }));
vi.mock('../src/settings/settings-tab', () => ({ BasesEnhancedSettingTab: class {} }));
vi.mock('../src/ui/visuals-manager', () => ({ BasesVisualsModal: class {} }));

import BasesEnhancedPlugin from '../src/main';
import { Notice } from 'obsidian';

describe('global settings startup', () => {
	it.each([
		['the plugin', { version: 999, unknown: { exact: true } }],
		['the visual settings', { version: 1, visuals: { schemaVersion: 999, unknown: { exact: true }, rules: [{ operator: 'future' }] } }],
	])('never writes or starts anything when a newer version of %s owns the settings', async (_name, raw) => {
		const plugin = new BasesEnhancedPlugin({} as App, {} as PluginManifest);
		const before = JSON.stringify(raw);
		vi.spyOn(plugin, 'loadData').mockResolvedValue(raw);
		const save = vi.spyOn(plugin, 'saveData');
		await plugin.onload();
		expect(save).not.toHaveBeenCalled();
		expect(JSON.stringify(raw)).toBe(before);
		expect((Notice as unknown as { messages: string[] }).messages.at(-1)).toContain('newer plugin');
		plugin.onunload();
		await plugin.finishSettingsWrites();
		expect(save).not.toHaveBeenCalled();
	});
});
