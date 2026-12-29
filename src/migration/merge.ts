import {
	isControlPosition,
	isRecord,
	normalizeNewButtonActions,
	type EnhancedSettings,
} from '../settings/enhanced-settings';

export const VISUALS_ID = 'bases-pill-colors';
export const UTILITIES_ID = 'bases-utilities';
export const SELECTORS_ID = 'custom-selectors';
/** The plugins whose settings are taken over as a whole. */
export type SourceId = typeof VISUALS_ID | typeof UTILITIES_ID;
/** The plugins that do the same as a part of this one. */
export type ConflictId = SourceId | typeof SELECTORS_ID;
export const SOURCE_NAMES: Record<ConflictId, string> = {
	[VISUALS_ID]: 'Bases Visuals',
	[UTILITIES_ID]: 'Bases Utilities',
	[SELECTORS_ID]: 'Custom Selectors',
};

/** Settings kept by key: an entry of the other plugin is added when the key is not there yet. */
const VISUALS_MAPS = ['options', 'propertyStrategies', 'knownProperties'] as const;
/** Lists of things with an ID, merged the same way. */
const VISUALS_LISTS = ['rules', 'scaleRules', 'layoutPresets'] as const;

export interface MergeResult<T> {
	value: T;
	/** How many settings were taken over. 0 when everything was there already. */
	added: number;
}

/**
 * Adds the settings of Bases Visuals, in the form this version saves, to this plugin's own. What is set here already is never
 * replaced, so running it twice changes nothing the second time.
 */
export function mergeVisuals(own: Record<string, unknown>, source: Record<string, unknown>): MergeResult<Record<string, unknown>> {
	const value: Record<string, unknown> = structuredClone(own);
	let added = 0;
	for (const key of VISUALS_MAPS) {
		if (!isRecord(source[key])) continue;
		const target: Record<string, unknown> = isRecord(value[key]) ? value[key] : {};
		for (const [id, entry] of Object.entries(source[key])) {
			// An option without a colour is only a value that was seen once.
			const existing = target[id];
			const replaceable = existing === undefined ||
				(key === 'options' && isRecord(existing) && existing.override === undefined && isRecord(entry) && entry.override !== undefined);
			if (!replaceable) continue;
			target[id] = structuredClone(entry);
			if (key !== 'knownProperties') added += 1;
		}
		value[key] = target;
	}
	for (const key of VISUALS_LISTS) {
		if (!Array.isArray(source[key])) continue;
		const target: unknown[] = Array.isArray(value[key]) ? [...value[key] as unknown[]] : [];
		const known = new Set(target.map(identity));
		for (const entry of source[key] as unknown[]) {
			if (known.has(identity(entry))) continue;
			known.add(identity(entry));
			target.push(structuredClone(entry));
			added += 1;
		}
		value[key] = target;
	}
	if (
		(own.paletteTemplateId === undefined || own.paletteTemplateId === 'default') &&
		typeof source.paletteTemplateId === 'string' && source.paletteTemplateId !== 'default'
	) {
		value.paletteTemplateId = source.paletteTemplateId;
		added += 1;
	}
	if ((own.lastColumnWidthPreset ?? null) === null && typeof source.lastColumnWidthPreset === 'number') {
		value.lastColumnWidthPreset = source.lastColumnWidthPreset;
		added += 1;
	}
	return { value, added };
}

/** Adds the settings of Bases Utilities. Its two options count only the first time. */
export function mergeUtilities(own: EnhancedSettings, source: Record<string, unknown>): MergeResult<EnhancedSettings> {
	const value: EnhancedSettings = { ...own, newButtonActions: { ...own.newButtonActions } };
	let added = 0;
	if (!own.migrations[UTILITIES_ID]) {
		if (isControlPosition(source.controlPosition) && source.controlPosition !== own.controlPosition) {
			value.controlPosition = source.controlPosition;
			added += 1;
		}
		if (typeof source.leftClickColumnSearch === 'boolean' && source.leftClickColumnSearch !== own.leftClickColumnSearch) {
			value.leftClickColumnSearch = source.leftClickColumnSearch;
			added += 1;
		}
	}
	for (const [key, action] of Object.entries(normalizeNewButtonActions(source.newButtonActions))) {
		if (key in value.newButtonActions) continue;
		value.newButtonActions[key] = action;
		added += 1;
	}
	return { value, added };
}

function identity(entry: unknown): string {
	return isRecord(entry) && typeof entry.id === 'string' ? `id:${entry.id}` : `json:${JSON.stringify(entry)}`;
}
