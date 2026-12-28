import {
	canonicalPropertyId,
	encodeOptionKey,
	equalValues,
	newerBlockReason,
	readStudioBase,
	readStudioView,
	readYamlMap,
	studioRules,
	studioScaleRules,
	writeStudioBase,
	type BlockWriteResult,
	type StudioBase,
} from '@gabrielbacha/bases-contract';
import type { App, TFile } from 'obsidian';
import { savePendingBaseChanges } from '../compatibility/pending-saves';
import {
	baseFromSettings,
	nativeDeclaredOptions,
	readPropertyContext,
	resolveWithAliases,
	scopedSettings,
} from '../settings/base-visual-store';
import { isRecord } from '../settings/enhanced-settings';
import type { BasesPillColorsSettings } from '../settings/types';
import { writeBackup } from './backup';

export interface BaseAdditions {
	/** Colours of single values. */
	colors: number;
	/** Pill styles of columns. */
	styles: number;
	/** Formatting rules and colour scales. */
	rules: number;
	/** Rules left out because they would hide a rule that a view of the Base has now. */
	leftOut: number;
}

export interface BasePlan extends BaseAdditions { file: TFile }

export interface ApplyPlan {
	/** The Bases that would change. */
	bases: BasePlan[];
	/** Bases that cannot be read, or that a newer version saved. */
	unusable: string[];
}

export interface ApplyResult {
	changed: string[];
	failed: string[];
	backup: string | null;
}

/** Whether there is anything to give to a Base. */
export function hasSharedVisuals(settings: BasesPillColorsSettings): boolean {
	return settings.rules.length > 0 || settings.scaleRules.length > 0 ||
		Object.keys(settings.propertyStrategies).length > 0 ||
		Object.values(settings.options).some((option) => option.override !== undefined);
}

/**
 * Gives the colours and rules in the plugin's own settings, as taken over from Bases Visuals, to
 * Base files. Tables read only what their Base holds. What a Base has already is never replaced.
 */
export class ApplyToBases {
	constructor(
		private readonly app: App,
		private readonly pluginFolder: string,
		private readonly settings: () => BasesPillColorsSettings,
	) {}

	async plan(): Promise<ApplyPlan> {
		const plan: ApplyPlan = { bases: [], unusable: [] };
		const files = this.app.vault.getFiles()
			.filter((file) => file.extension === 'base')
			.sort((left, right) => left.path.localeCompare(right.path, undefined, { numeric: true }));
		for (const file of files) {
			const filled = await this.app.vault.read(file).then((source) => fillBase(source, this.settings()), () => null);
			if (!filled) plan.unusable.push(file.path);
			else if (filled.next) plan.bases.push({ file, ...filled.additions });
		}
		return plan;
	}

	/** Throws, with no Base changed, when the backup cannot be written. */
	async run(files: readonly TFile[], now = new Date()): Promise<ApplyResult> {
		const result: ApplyResult = { changed: [], failed: [], backup: null };
		if (!files.length) return result;
		const originals: Array<[string, string]> = [];
		for (const file of files) {
			await savePendingBaseChanges(this.app, file);
			originals.push([`bases/${file.path}`, await this.app.vault.read(file)]);
		}
		result.backup = await writeBackup(this.app.vault.adapter, this.pluginFolder, now, originals);
		for (const file of files) {
			try {
				let outcome: BlockWriteResult<StudioBase> | null = null;
				let unusable = false;
				await savePendingBaseChanges(this.app, file);
				await this.app.vault.process(file, (source) => {
					const filled = fillBase(source, this.settings());
					unusable = !filled;
					if (!filled?.next) return source;
					outcome = writeStudioBase(source, filled.current, filled.next);
					return outcome.source;
				});
				const written = outcome as BlockWriteResult<StudioBase> | null;
				if (unusable || (written && written.status !== 'saved')) result.failed.push(file.path);
				else if (written) result.changed.push(file.path);
			} catch (error) {
				console.error(`Bases Enhanced: ${file.path} was not changed.`, error);
				result.failed.push(file.path);
			}
		}
		return result;
	}
}

interface FilledBase {
	current: StudioBase;
	/** Null when there is nothing to add. */
	next: StudioBase | null;
	additions: BaseAdditions;
}

/** The Base's block with what it lacks added. Null when the Base must not be written. */
export function fillBase(source: string, shared: BasesPillColorsSettings): FilledBase | null {
	const read = readYamlMap(source, []);
	if (read.status !== 'present' || newerBlockReason(read.value)) return null;
	const parsed = read.value;
	const current = readStudioBase(parsed);
	const context = readPropertyContext(parsed);
	const used = new Set([
		...context.definedPropertyIds,
		...context.referencedPropertyIds,
		...Object.keys(current.properties ?? {}),
	]);
	/** The property as the Base names it, or null when the Base does not use it. */
	const inBase = (propertyId: string): string | null => {
		const resolved = resolveWithAliases(context.aliases, canonicalPropertyId(propertyId));
		return used.has(resolved) ? resolved : null;
	};
	const settings = scopedSettings(shared, current, {});
	const additions: BaseAdditions = { colors: 0, styles: 0, rules: 0, leftOut: 0 };

	const declared = nativeDeclaredOptions(parsed.properties);
	for (const option of Object.values(shared.options)) {
		const propertyId = option.override && inBase(option.propertyId);
		if (!propertyId) continue;
		const key = encodeOptionKey({ propertyId, value: option.value });
		if (settings.options[key]?.override) continue;
		if (declared[propertyId]?.some((item) => item.value === option.value && item.color !== undefined)) continue;
		settings.options[key] = { propertyId, value: option.value, override: structuredClone(option.override) };
		additions.colors += 1;
	}
	for (const [id, strategy] of Object.entries(shared.propertyStrategies)) {
		const propertyId = inBase(id);
		if (!propertyId || settings.propertyStrategies[propertyId]) continue;
		settings.propertyStrategies[propertyId] = structuredClone(strategy);
		additions.styles += 1;
	}

	const views = (Array.isArray(parsed.views) ? parsed.views as unknown[] : []).filter(isRecord).map((view) => readStudioView(view));
	const viewRules = views.flatMap((view) => studioRules(view, 'view'));
	const viewScales = views.flatMap((view) => studioScaleRules(view, 'view'));
	const scales = [...settings.scaleRules, ...viewScales];
	const known = new Set([...settings.rules, ...viewRules, ...scales].map((rule) => rule.id));
	// The first rule that matches counts, and those of the Base come before those of its views.
	for (const rule of shared.rules) {
		const propertyId = known.has(rule.id) ? null : inBase(rule.propertyId);
		if (!propertyId) continue;
		const hides = rule.target === 'row'
			? viewRules.some((other) => other.target === 'row')
			: viewRules.some((other) => other.target === 'cell' && other.propertyId === propertyId) ||
				scales.some((scale) => scale.propertyId === propertyId);
		if (hides) {
			additions.leftOut += 1;
			continue;
		}
		settings.rules.push({ ...structuredClone(rule), propertyId, scope: 'base' });
		additions.rules += 1;
	}
	for (const scale of shared.scaleRules) {
		const propertyId = known.has(scale.id) ? null : inBase(scale.propertyId);
		if (!propertyId) continue;
		if (scales.some((other) => other.propertyId === propertyId)) {
			additions.leftOut += 1;
			continue;
		}
		settings.scaleRules.push({ ...structuredClone(scale), propertyId, scope: 'base' });
		additions.rules += 1;
	}

	if (!additions.colors && !additions.styles && !additions.rules) return { current, next: null, additions };
	const next = baseFromSettings(settings, current, shared.paletteTemplateId);
	return { current, next: equalValues(next, current) ? null : next, additions };
}
