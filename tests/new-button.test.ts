import { TFile, type App } from 'obsidian';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { EnhancedSettingsStore } from '../src/settings/enhanced-settings';
import { NewButtonActions } from '../src/utilities/new-button/new-button';
import { applyTemplate } from '../src/utilities/new-button/template';

vi.mock('../src/utilities/new-button/template', () => ({ applyTemplate: vi.fn(async () => undefined) }));

beforeEach(() => { vi.useFakeTimers(); vi.mocked(applyTemplate).mockClear(); });
afterEach(() => { vi.useRealTimers(); });

function note(path: string): TFile {
	return Object.assign(Object.create(TFile.prototype) as TFile, { path, extension: 'md' });
}

function setUp(): NewButtonActions {
	const app = { vault: { getAbstractFileByPath: note } } as unknown as App;
	const store = { settings: { newButtonActions: { base: { type: 'template', templatePath: 'T.md' } } } };
	return new NewButtonActions(app, store as unknown as EnhancedSettingsStore);
}

it('gives each of two notes made in quick succession its template', () => {
	const actions = setUp();
	for (const path of ['1.md', '2.md']) {
		actions.run('base');
		actions.onCreate(note(path));
		vi.advanceTimersByTime(50);
	}
	// Not asked for by the button.
	actions.onCreate(note('3.md'));
	vi.advanceTimersByTime(1000);
	expect(vi.mocked(applyTemplate).mock.calls.map(([, file]) => file.path)).toEqual(['1.md', '2.md']);
});

it('adds no template after the plugin is turned off', () => {
	const actions = setUp();
	actions.run('base');
	actions.onCreate(note('1.md'));
	actions.dispose();
	vi.advanceTimersByTime(1000);
	expect(applyTemplate).not.toHaveBeenCalled();
});
