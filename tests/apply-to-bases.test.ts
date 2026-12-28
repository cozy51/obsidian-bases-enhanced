import { readStudioBase, readYamlMap } from '@gabrielbacha/bases-contract';
import type { App, TFile } from 'obsidian';
import { describe, expect, it } from 'vitest';
import { ApplyToBases, fillBase } from '../src/migration/apply-to-bases';
import { SettingsStore } from '../src/settings/settings-store';

const rule = (id: string, propertyId: string, target: 'row' | 'cell' = 'cell') => ({
	id, name: id, enabled: true, propertyId, operator: 'equals', operand: 'x', target, color: { kind: 'preset', name: 'red' }, backgroundOpacity: 20,
});
const color = (propertyId: string, value: string, name = 'green-sea') => ({ propertyId, value, override: { kind: 'preset', name } });
const shared = SettingsStore.normalize({
	schemaVersion: 11,
	options: { a: color('note.status', 'Done'), b: color('note.status', 'Open', 'pomegranate'), c: color('note.other', 'X') },
	propertyStrategies: { 'note.status': { mode: 'single', preset: 'blue' }, 'note.other': { mode: 'status' } },
	rules: [rule('r1', 'note.status'), rule('r2', 'note.other')],
});
const PLAIN = 'filters: file.inFolder("A")\nviews:\n  - type: table\n    name: V\n    order: [file.name, status]\n    custom: keep # note\n';
const studio = (source: string) => {
	const read = readYamlMap(source, []);
	return readStudioBase(read.status === 'present' ? read.value : {});
};
const ids = (rules: unknown) => (rules as Array<{ id: string }>).map((item) => item.id);

function vault(files: Record<string, string>, failBackup = false) {
	const disk = new Map(Object.entries(files));
	const backups = new Map<string, string>();
	const folders = new Set<string>();
	const list = [...disk.keys()].map((path) => ({ path, extension: path.split('.').pop() }) as unknown as TFile);
	const app = {
		workspace: { getLeavesOfType: () => [] },
		vault: {
			getFiles: () => list,
			read: async (file: TFile) => disk.get(file.path)!,
			process: async (file: TFile, change: (source: string) => string) => { disk.set(file.path, change(disk.get(file.path)!)); },
			adapter: {
				exists: async (path: string) => folders.has(path) || backups.has(path),
				mkdir: async (path: string) => { folders.add(path); },
				write: async (path: string, text: string) => {
					if (failBackup) throw new Error('disk full');
					if (!folders.has(path.replace(/\/[^/]*$/, ''))) throw new Error(`no folder for ${path}`);
					backups.set(path, text);
				},
			},
		},
	} as unknown as App;
	return { disk, backups, files: list, apply: new ApplyToBases(app, 'plugin', () => shared) };
}

describe('applying the shared colours and rules to Bases', () => {
	it('adds what the Base lacks, only for the columns it uses', async () => {
		const { disk, backups, files, apply } = vault({ 'dir/a.base': PLAIN, 'note.md': 'text' });
		const plan = await apply.plan();
		expect(plan).toEqual({ bases: [{ file: files[0], colors: 2, styles: 1, rules: 1, leftOut: 0 }], unusable: [] });
		const result = await apply.run(plan.bases.map((base) => base.file), new Date('2026-01-02T03:04:05Z'));
		expect(result).toMatchObject({ changed: ['dir/a.base'], failed: [] });
		expect(backups.get(`${result.backup}/bases/dir/a.base`)).toBe(PLAIN);
		const written = disk.get('dir/a.base')!;
		const block = studio(written);
		expect(Object.keys(block.properties ?? {})).toEqual(['note.status']);
		expect(block.properties?.['note.status']?.options).toEqual([{ value: 'Done', color: 'green-sea' }, { value: 'Open', color: 'pomegranate' }]);
		expect(ids(block.rules)).toEqual(['r1']);
		expect(written).toContain('custom: keep # note');
		// Again: nothing left to add.
		expect((await apply.plan()).bases).toEqual([]);
		await apply.run(files.slice(0, 1));
		expect(disk.get('dir/a.base')).toBe(written);
	});

	it('keeps what the Base has', () => {
		const source = `${PLAIN}basesStudio:\n  version: 1\n  properties:\n    note.status:\n      options: [{value: Done, color: purple, label: Fin}]\n      pills: {wrap: true}\n  rules:\n    - {id: own, name: Own, enabled: true, propertyId: note.status, operator: equals, operand: y, target: cell, color: {kind: preset, name: blue}}\n`;
		const filled = fillBase(source, shared)!;
		expect(filled.additions).toEqual({ colors: 1, styles: 0, rules: 1, leftOut: 0 });
		expect(filled.next!.properties!['note.status']).toMatchObject({
			options: [{ value: 'Done', color: 'purple', label: 'Fin' }, { value: 'Open', color: 'pomegranate' }], pills: { wrap: true },
		});
		expect(ids(filled.next!.rules)).toEqual(['own', 'r1']);
	});

	it('leaves out a rule that would hide a rule of a view', () => {
		const source = `${PLAIN}    basesStudio:\n      rules:\n        - {id: view, name: View, enabled: true, propertyId: note.status, operator: equals, operand: y, target: cell, color: {kind: preset, name: blue}}\n`;
		expect(fillBase(source, shared)!.additions).toMatchObject({ rules: 0, leftOut: 1 });
	});

	it('does not touch a Base it cannot read or that a newer version saved', async () => {
		const files = { 'broken.base': 'views: [', 'newer.base': `${PLAIN}basesStudio:\n  version: 99\n` };
		const { disk, apply, files: list } = vault(files);
		expect(await apply.plan()).toEqual({ bases: [], unusable: ['broken.base', 'newer.base'] });
		expect((await apply.run(list)).failed).toEqual(['broken.base', 'newer.base']);
		expect(Object.fromEntries(disk)).toEqual(files);
	});

	it('changes no Base when the backup fails', async () => {
		const { disk, files, apply } = vault({ 'a.base': PLAIN }, true);
		await expect(apply.run(files)).rejects.toThrow('disk full');
		expect(disk.get('a.base')).toBe(PLAIN);
	});
});
