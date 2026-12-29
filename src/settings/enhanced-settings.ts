import { normalizeDefinitions, type SelectDefinition } from '../utilities/property-select/definitions';
import { normalizeSelectionModes, type SelectionModes } from '../utilities/property-select/selection-mode';
import type { BasesPillColorsSettings } from './types';

/** The features a user can turn on and off one by one, in the order the settings show them. */
export const FEATURES = [
	'pillColors',
	'conditionalFormatting',
	'columnAppearance',
	'pillWrap',
	'textWrap',
	'alignment',
	'rowHeight',
	'inlineRename',
	'groupAdd',
	'pillKeyboard',
	'textLinks',
	'columnSearch',
	'pagination',
	'newButton',
	'propertySelect',
] as const;
export type Feature = typeof FEATURES[number];
export type FeatureFlags = Record<Feature, boolean>;

export const CONTROL_POSITIONS = ['top', 'bottom', 'both'] as const;
export type ControlPosition = typeof CONTROL_POSITIONS[number];

export type NewButtonAction =
	| { type: 'template'; templatePath: string }
	| { type: 'command'; commandId: string; commandName: string };

export interface MigrationRecord {
	/** ISO date of the last run. */
	at: string;
	/** Where the backup of that run is, relative to the vault. */
	backup: string;
}

export interface EnhancedSettings {
	features: FeatureFlags;
	controlPosition: ControlPosition;
	leftClickColumnSearch: boolean;
	/** Keyed `<path of the note or Base>::<view name>`, as Bases Utilities stores them. */
	newButtonActions: Record<string, NewButtonAction>;
	/** The choices of properties, for the vault or a folder. */
	selectProperties: SelectDefinition[];
	/** The list properties that take one value, by property name. */
	selectionModes: SelectionModes;
	/** Which other plugins' settings were taken over, by plugin ID. */
	migrations: Record<string, MigrationRecord>;
	/** Fields a newer version saved: kept as they are. */
	unknown: Record<string, unknown>;
}

/** What is in the plugin's data.json. */
export interface PluginData {
	version: number;
	enhanced: Omit<EnhancedSettings, 'unknown'>;
	visuals: Partial<BasesPillColorsSettings> | Record<string, unknown>;
}

export const DATA_VERSION = 1;

const KNOWN_KEYS = new Set(['features', 'controlPosition', 'leftClickColumnSearch', 'newButtonActions', 'selectProperties', 'selectionModes', 'migrations']);

export function defaultEnhancedSettings(): EnhancedSettings {
	return {
		features: Object.fromEntries(FEATURES.map((feature) => [feature, true])) as FeatureFlags,
		controlPosition: 'top',
		leftClickColumnSearch: true,
		newButtonActions: {},
		selectProperties: [],
		selectionModes: {},
		migrations: {},
		unknown: {},
	};
}

export function normalizeEnhancedSettings(raw: unknown): EnhancedSettings {
	const settings = defaultEnhancedSettings();
	if (!isRecord(raw)) return settings;
	if (isRecord(raw.features)) {
		// A flag this version does not know (saved by a newer one) is carried along.
		for (const [feature, enabled] of Object.entries(raw.features)) {
			if (typeof enabled === 'boolean') (settings.features as Record<string, boolean>)[feature] = enabled;
		}
	}
	if (isControlPosition(raw.controlPosition)) settings.controlPosition = raw.controlPosition;
	if (typeof raw.leftClickColumnSearch === 'boolean') settings.leftClickColumnSearch = raw.leftClickColumnSearch;
	settings.newButtonActions = normalizeNewButtonActions(raw.newButtonActions);
	settings.selectProperties = normalizeDefinitions(raw.selectProperties);
	settings.selectionModes = normalizeSelectionModes(raw.selectionModes);
	if (isRecord(raw.migrations)) {
		for (const [id, record] of Object.entries(raw.migrations)) {
			if (isRecord(record) && typeof record.at === 'string' && typeof record.backup === 'string') {
				settings.migrations[id] = { at: record.at, backup: record.backup };
			}
		}
	}
	for (const [key, value] of Object.entries(raw)) if (!KNOWN_KEYS.has(key)) settings.unknown[key] = value;
	return settings;
}

export function serializeEnhancedSettings(settings: EnhancedSettings): Record<string, unknown> {
	const { unknown, ...known } = settings;
	return { ...unknown, ...known };
}

export function normalizeNewButtonActions(raw: unknown): Record<string, NewButtonAction> {
	const actions: Record<string, NewButtonAction> = {};
	if (!isRecord(raw)) return actions;
	for (const [key, action] of Object.entries(raw)) {
		if (!isRecord(action)) continue;
		if (action.type === 'template' && typeof action.templatePath === 'string') {
			actions[key] = { type: 'template', templatePath: action.templatePath };
		} else if (action.type === 'command' && typeof action.commandId === 'string') {
			actions[key] = {
				type: 'command',
				commandId: action.commandId,
				commandName: typeof action.commandName === 'string' ? action.commandName : action.commandId,
			};
		}
	}
	return actions;
}

export function isControlPosition(value: unknown): value is ControlPosition {
	return CONTROL_POSITIONS.includes(value as ControlPosition);
}

export function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The plugin-wide settings, with a listener list for the parts that react to a change. */
export class EnhancedSettingsStore {
	private readonly listeners = new Set<() => void>();

	constructor(
		public settings: EnhancedSettings,
		private readonly save: () => Promise<void> | void,
	) {}

	isEnabled(feature: Feature): boolean {
		return this.settings.features[feature];
	}

	update(change: Partial<EnhancedSettings>): void {
		this.settings = { ...this.settings, ...change };
		void this.save();
		for (const listener of [...this.listeners]) listener();
	}

	setFeature(feature: Feature, enabled: boolean): void {
		if (this.settings.features[feature] === enabled) return;
		this.update({ features: { ...this.settings.features, [feature]: enabled } });
	}

	setNewButtonAction(key: string, action: NewButtonAction | null): void {
		const newButtonActions = { ...this.settings.newButtonActions };
		if (action) newButtonActions[key] = action;
		else delete newButtonActions[key];
		this.update({ newButtonActions });
	}

	/** Adds a definition, or replaces the one with the same ID. */
	saveSelectDefinition(definition: SelectDefinition): void {
		const { selectProperties } = this.settings;
		const exists = selectProperties.some(({ id }) => id === definition.id);
		this.update({ selectProperties: exists
			? selectProperties.map((other) => other.id === definition.id ? definition : other)
			: [...selectProperties, definition] });
	}

	removeSelectDefinition(id: string): void {
		this.update({ selectProperties: this.settings.selectProperties.filter((definition) => definition.id !== id) });
	}

	/** Keeps the choices of an automatic definition, which may not be saved yet: a note outside the folders with choices has none. */
	rememberOptions(definition: SelectDefinition, options: string[]): void {
		const stored = this.settings.selectProperties.find(({ id }) => id === definition.id);
		if (stored?.options.length !== options.length) this.saveSelectDefinition({ ...definition, options });
	}

	/** Adds a choice to a definition that is still there. */
	addSelectOption(id: string, option: string): void {
		const definition = this.settings.selectProperties.find((candidate) => candidate.id === id);
		if (!definition || definition.options.includes(option)) return;
		this.saveSelectDefinition({ ...definition, options: [...definition.options, option] });
	}

	subscribe(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}
}
