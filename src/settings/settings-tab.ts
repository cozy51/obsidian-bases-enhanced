import { PluginSettingTab, type App, type Setting, type SettingDefinitionItem, type TFile } from 'obsidian';
import { canDisablePlugins } from '../compatibility/other-plugins';
import { t, type TranslationKey } from '../i18n';
import type BasesEnhancedPlugin from '../main';
import type { SelectorSource } from '../migration/custom-selectors';
import { CustomSelectorsModal } from '../migration/custom-selectors-modal';
import { SELECTORS_ID, SOURCE_NAMES, type ConflictId } from '../migration/merge';
import { ApplyToBasesModal } from '../migration/apply-to-bases-modal';
import type { SourceState } from '../migration/migration';
import { createDefinition, sameProperty } from '../utilities/property-select/definitions';
import { folderExists, scopeLabel } from '../utilities/property-select/scope-fields';
import { FEATURES, isControlPosition, type EnhancedSettingsStore, type Feature } from './enhanced-settings';

const FEATURE_PREFIX = 'feature.';
const DISPLAY_FEATURES: readonly Feature[] = [
	'pillColors', 'conditionalFormatting', 'columnAppearance', 'pillWrap', 'textWrap', 'alignment', 'rowHeight',
];
const OPERATION_FEATURES: readonly Feature[] = [
	'columnSearch', 'newButton', 'inlineRename', 'groupAdd', 'pillKeyboard', 'textLinks',
];
const REPOSITORY = 'https://github.com/cozy51/obsidian-bases-enhanced';
const VISUALS_REPOSITORY = 'https://github.com/gabrielbacha/obsidian-base-visuals';
const UTILITIES_REPOSITORY = 'https://github.com/BagOfTips/Bases-Utilities';

interface SettingDefinitionRow { name: string; desc: string; render(setting: Setting): void }

export class BasesEnhancedSettingTab extends PluginSettingTab {
	private sources: SourceState[] | null = null;
	private report = '';
	private selectors: SelectorSource | null = null;
	private selectorReport = '';
	private applyReport = '';

	constructor(app: App, private readonly owner: BasesEnhancedPlugin, private readonly store: EnhancedSettingsStore) {
		super(app, owner);
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		if (!this.sources) void this.detect();
		return [
			{ type: 'group', heading: t('settings.general'), items: [
				{ name: t('settings.language'), desc: t('settings.languageDetail') },
				{ name: t('settings.perView'), desc: t('settings.perViewDetail') },
			] },
			{ type: 'group', heading: t('settings.display'), items: DISPLAY_FEATURES.map((feature) => this.featureToggle(feature)) },
			{ type: 'group', heading: t('settings.operation'), items: [
				...OPERATION_FEATURES.map((feature) => this.featureToggle(feature)),
				{
					name: t('settings.leftClick'),
					desc: t('settings.leftClickDetail'),
					control: { type: 'toggle', key: 'leftClickColumnSearch', disabled: () => !this.store.isEnabled('columnSearch') },
				},
			] },
			{ type: 'group', heading: t('settings.pagination'), items: [
				this.featureToggle('pagination'),
				{
					name: t('pagination.position'),
					desc: t('settings.positionDetail'),
					control: {
						type: 'dropdown',
						key: 'controlPosition',
						options: { top: t('pagination.top'), bottom: t('pagination.bottom'), both: t('pagination.both') },
						disabled: () => !this.store.isEnabled('pagination'),
					},
				},
			] },
			{ type: 'group', heading: t('settings.select'), items: [this.featureToggle('propertySelect')] },
			{
				type: 'list',
				heading: t('select.list'),
				emptyState: t('select.listEmpty'),
				addItem: { name: t('select.add'), action: () => this.owner.selectActions.create({}, () => this.update()) },
				items: this.definitions(),
			},
			{ type: 'group', heading: t('settings.migration'), items: [
				...this.conflicts(),
				{
					name: t('migration.run'),
					desc: this.migrationText(),
					render: (setting) => {
						setting.addButton((button) => button
							.setButtonText(t('migration.start'))
							.setDisabled(!this.sources?.some((source) => source.status === 'found'))
							.onClick(() => {
								button.setDisabled(true);
								void this.migrate();
							}));
					},
				},
				{
					name: t('selectors.name'),
					desc: this.selectorText(),
					render: (setting) => {
						const { selectors } = this;
						setting.addButton((button) => button
							.setButtonText(t('selectors.start'))
							.setDisabled(selectors?.status !== 'found' || !selectors.selectors.length)
							.onClick(() => {
								if (selectors?.status !== 'found') return;
								new CustomSelectorsModal(this.app, selectors.selectors, (names, scope) => {
									void this.owner.runSelectorMigration(names, scope).then((report) => {
										this.selectorReport = report;
										this.update();
									});
								}).open();
							}));
					},
				},
				{
					name: t('apply.name'),
					desc: this.applyText(),
					render: (setting) => {
						setting.addButton((button) => button
							.setButtonText(t('apply.start'))
							.setDisabled(!this.owner.canApplyToBases())
							.onClick(() => void this.chooseBases()));
					},
				},
			] },
			{ type: 'group', heading: t('settings.about'), items: [
				{
					name: `${this.owner.manifest.name} ${this.owner.manifest.version}`,
					desc: t('settings.aboutDetail'),
					render: (setting) => {
						setting.addButton((button) => button.setButtonText('GitHub').onClick(() => openLink(REPOSITORY)));
					},
				},
				{
					name: t('settings.credits'),
					desc: t('settings.creditsDetail'),
					render: (setting) => {
						setting.addButton((button) => button.setButtonText('Bases Visuals').onClick(() => openLink(VISUALS_REPOSITORY)));
						setting.addButton((button) => button.setButtonText('Bases Utilities').onClick(() => openLink(UTILITIES_REPOSITORY)));
					},
				},
			] },
		];
	}

	getControlValue(key: string): unknown {
		const feature = featureOf(key);
		if (feature) return this.store.isEnabled(feature);
		if (key === 'controlPosition') return this.store.settings.controlPosition;
		if (key === 'leftClickColumnSearch') return this.store.settings.leftClickColumnSearch;
		return undefined;
	}

	setControlValue(key: string, value: unknown): void {
		const feature = featureOf(key);
		if (feature && typeof value === 'boolean') this.store.setFeature(feature, value);
		else if (key === 'controlPosition' && isControlPosition(value)) this.store.update({ controlPosition: value });
		else if (key === 'leftClickColumnSearch' && typeof value === 'boolean') this.store.update({ leftClickColumnSearch: value });
		// Settings that depend on this one are turned on or off with it.
		if (feature === 'columnSearch' || feature === 'pagination') this.update();
	}

	hide(): void {
		this.sources = null;
		this.report = '';
		this.selectorReport = '';
	}

	private featureToggle(feature: Feature): SettingDefinitionItem & { name: string; desc: string } {
		return {
			name: t(`feature.${feature}`),
			desc: t(`feature.${feature}.detail`),
			control: { type: 'toggle', key: `${FEATURE_PREFIX}${feature}` },
		};
	}

	private definitions(): SettingDefinitionRow[] {
		const actions = this.owner.selectActions;
		const redraw = () => this.update();
		const { selectProperties, selectionModes } = this.store.settings;
		const rows: SettingDefinitionRow[] = selectProperties.map((definition) => {
			const missing = definition.folder !== null && !folderExists(this.app, definition.folder);
			const options = definition.options.join(', ');
			const single = actions.modeOf(definition.property) === 'single';
			return {
				name: `${definition.property} — ${scopeLabel(definition)}`,
				desc: missing ? t('select.missingFolder') : single ? t('mode.listed', { options }) : options,
				render: (setting) => {
					if (missing) setting.settingEl.addClass('be-setting-warning');
					setting.addExtraButton((button) => button.setIcon('pencil').setTooltip(t('select.edit')).onClick(() => actions.edit(definition, redraw)));
					setting.addExtraButton((button) => button.setIcon('copy').setTooltip(t('select.copy')).onClick(() => {
						const { id } = createDefinition();
						actions.create({ ...definition, id }, redraw);
					}));
					setting.addExtraButton((button) => button.setIcon('trash-2').setTooltip(t('select.remove')).onClick(() => actions.remove(definition, redraw)));
				},
			};
		});
		// Set in a column's menu, without choices of its own.
		for (const property of Object.keys(selectionModes)) {
			if (selectProperties.some((definition) => sameProperty(definition.property, property))) continue;
			rows.push({
				name: property,
				desc: t('mode.listedPlain'),
				render: (setting) => {
					setting.addExtraButton((button) => button.setIcon('pencil').setTooltip(t('select.menuSet')).onClick(() => actions.create({ property }, redraw)));
					setting.addExtraButton((button) => button.setIcon('trash-2').setTooltip(t('mode.toMultiple')).onClick(() => actions.setMode(property, 'multiple', redraw)));
				},
			});
		}
		return rows;
	}

	private selectorText(): DocumentFragment {
		return createFragment((fragment) => {
			fragment.createDiv({ text: t('selectors.detail') });
			const { selectors } = this;
			const last = this.store.settings.migrations[SELECTORS_ID];
			if (selectors) {
				const count = selectors.status === 'found' ? selectors.selectors.length : 0;
				const text = count ? t('selectors.found', { count }) : t(selectors.status === 'unreadable' ? 'migration.unreadable' : 'migration.missing');
				fragment.createDiv({ text: `${SOURCE_NAMES[SELECTORS_ID]}: ${text}${last ? ` ${t('migration.last', { date: new Date(last.at).toLocaleString() })}` : ''}` });
			}
			for (const line of this.selectorReport.split('\n').filter(Boolean)) fragment.createDiv({ cls: 'be-setting-result', text: line });
		});
	}

	private conflicts(): SettingDefinitionRow[] {
		return this.owner.conflictingPlugins().map((id) => ({
			name: t('conflict.title', { name: SOURCE_NAMES[id] }),
			desc: t(conflictText(id)),
			render: (setting) => {
				setting.settingEl.addClass('be-setting-warning');
				if (!canDisablePlugins(this.app)) return;
				setting.addButton((button) => button
					.setButtonText(t('conflict.disable', { name: SOURCE_NAMES[id] }))
					.onClick(() => {
						button.setDisabled(true);
						void this.owner.disableConflicting(id).then(() => this.update());
					}));
			},
		}));
	}

	private migrationText(): DocumentFragment {
		return createFragment((fragment) => {
			fragment.createDiv({ text: t('migration.detail') });
			for (const source of this.sources ?? []) {
				const last = this.store.settings.migrations[source.id];
				fragment.createDiv({
					text: `${SOURCE_NAMES[source.id]}: ${t(`migration.${source.status}`)}${last ? ` ${t('migration.last', { date: new Date(last.at).toLocaleString() })}` : ''}`,
				});
			}
			for (const line of this.report.split('\n').filter(Boolean)) fragment.createDiv({ cls: 'be-setting-result', text: line });
		});
	}

	private applyText(): DocumentFragment {
		return createFragment((fragment) => {
			fragment.createDiv({ text: t('apply.detail') });
			for (const line of this.applyReport.split('\n').filter(Boolean)) fragment.createDiv({ cls: 'be-setting-result', text: line });
		});
	}

	private async chooseBases(): Promise<void> {
		const plan = await this.owner.planApplyToBases();
		if (plan.bases.length) {
			new ApplyToBasesModal(this.app, plan, (files) => void this.applyTo(files)).open();
			return;
		}
		this.applyReport = [
			t('apply.nothing'),
			plan.unusable.length ? t('apply.unusable', { paths: plan.unusable.join(', ') }) : '',
		].filter(Boolean).join('\n');
		this.update();
	}

	private async applyTo(files: TFile[]): Promise<void> {
		this.applyReport = await this.owner.applyToBases(files);
		this.update();
	}

	private async detect(): Promise<void> {
		this.sources = [];
		[this.sources, this.selectors] = await Promise.all([this.owner.migration.detect(), this.owner.selectorMigration.detect()]);
		if (this.containerEl.isConnected) this.update();
	}

	private async migrate(): Promise<void> {
		this.report = await this.owner.runMigration();
		this.sources = await this.owner.migration.detect();
		this.update();
	}
}

export function conflictText(id: ConflictId): TranslationKey {
	if (id === SELECTORS_ID) return 'conflict.selectors';
	return id === 'bases-utilities' ? 'conflict.utilities' : 'conflict.visuals';
}

function featureOf(key: string): Feature | null {
	if (!key.startsWith(FEATURE_PREFIX)) return null;
	const name = key.slice(FEATURE_PREFIX.length);
	return FEATURES.find((feature) => feature === name) ?? null;
}

function openLink(url: string): void {
	window.open(url, '_blank', 'noopener,noreferrer');
}
