import { Notice, Plugin, type EventRef, type TFile } from 'obsidian';
import type { BaseController, BaseViewConfig } from './compatibility/base-controller';
import {
	findNativeTableView,
	getNativeColumnAppearance,
	getNativeViewConfig,
} from './compatibility/native-table-view';
import { disablePlugin, isPluginEnabled } from './compatibility/other-plugins';
import { t } from './i18n';
import { SOURCE_NAMES, UTILITIES_ID, VISUALS_ID, type SourceId } from './migration/merge';
import { ApplyToBases, hasSharedVisuals, type ApplyPlan } from './migration/apply-to-bases';
import { Migration, type MigrationResult } from './migration/migration';
import { BaseVisualStoreRepository } from './settings/base-visual-store';
import {
	DATA_VERSION,
	EnhancedSettingsStore,
	isRecord,
	normalizeEnhancedSettings,
	serializeEnhancedSettings,
	type EnhancedSettings,
	type FeatureFlags,
} from './settings/enhanced-settings';
import { SettingsStore } from './settings/settings-store';
import { BasesEnhancedSettingTab } from './settings/settings-tab';
import { BasesVisualsModal, type ManagerSection } from './ui/visuals-manager';
import { BaseViewManager } from './utilities/base-view-manager';
import type { ColumnLayoutHost } from './visuals/alignment/column-layout-view';
import { ColorPopover } from './visuals/colors/color-popover';
import { ColumnPillPopover } from './visuals/pills/column-pill-popover';
import { RowHeightManager } from './visuals/row-height/row-height-manager';
import type { LayoutControls } from './visuals/row-height/view-layout-section';
import { PillEnhancer } from './visuals/table-enhancer';

const CONFLICTS: readonly SourceId[] = [VISUALS_ID, UTILITIES_ID];

export default class BasesEnhancedPlugin extends Plugin {
	migration!: Migration;
	private applying!: ApplyToBases;
	private visuals!: SettingsStore;
	private enhanced!: EnhancedSettingsStore;
	private baseStores!: BaseVisualStoreRepository;
	private popover!: ColorPopover;
	private columnPopover!: ColumnPillPopover;
	private enhancer!: PillEnhancer;
	private rowHeights!: RowHeightManager;
	private baseViews!: BaseViewManager;
	/** What data.json held, for the fields this version does not know. */
	private stored: Record<string, unknown> = {};
	private writes: Promise<void> = Promise.resolve();
	private active = false;
	private flags: FeatureFlags | null = null;
	private visualsRunning = false;
	private utilitiesRunning = false;
	private readonly warned = new Set<SourceId>();

	async onload(): Promise<void> {
		const raw: unknown = await this.loadData();
		this.stored = isRecord(raw) ? raw : {};
		const isFirstStart = !isRecord(raw);
		if (
			(typeof this.stored.version === 'number' && this.stored.version > DATA_VERSION) ||
			SettingsStore.futureVersion(this.stored.visuals)
		) {
			new Notice(t('store.newerVersion'));
			return;
		}
		this.active = true;
		this.visuals = new SettingsStore(
			SettingsStore.compactForPersistence(SettingsStore.normalize(this.stored.visuals)),
			() => this.save(),
			() => new Notice(t('store.saveFailed')),
		);
		this.enhanced = new EnhancedSettingsStore(normalizeEnhancedSettings(this.stored.enhanced), () =>
			this.save().catch(() => void new Notice(t('store.saveFailed'))));
		this.migration = this.createMigration();
		this.applying = new ApplyToBases(this.app, this.pluginFolder(), () => this.visuals.settings);
		this.createFeatures();
		this.addSettingTab(new BasesEnhancedSettingTab(this.app, this, this.enhanced));
		this.addCommand({
			id: 'toggle-pagination',
			name: t('command.togglePagination'),
			callback: () => this.baseViews.togglePagination(),
		});
		this.addCommand({
			id: 'first-page',
			name: t('command.firstPage'),
			callback: () => this.baseViews.goToFirstPage(),
		});
		this.app.workspace.onLayoutReady(() => {
			if (!this.active) return;
			this.syncRunning();
			this.registerEvent(this.app.workspace.on('layout-change', () => this.syncRunning()));
			if (isFirstStart) void this.offerMigration();
		});
	}

	onunload(): void {
		if (!this.active) return;
		this.active = false;
		this.enhancer.stop();
		this.rowHeights.detachAll();
		this.baseViews.stop();
		this.popover.close();
		this.columnPopover.close();
		// Obsidian's unload hook cannot wait; the retained stores own the final queued writes.
		void this.finishSettingsWrites();
	}

	async finishSettingsWrites(): Promise<void> {
		await Promise.all([
			this.baseStores?.dispose().catch(() => new Notice(t('store.closeFailed'))),
			this.visuals?.dispose(),
		]);
		await this.writes;
	}

	/** The plugins this one replaces that are turned on now. */
	conflictingPlugins(): SourceId[] {
		return CONFLICTS.filter((id) => isPluginEnabled(this.app, id));
	}

	/** Only on the user's request. The other plugin's files stay where they are. */
	async disableConflicting(id: SourceId): Promise<void> {
		try {
			await disablePlugin(this.app, id);
		} catch {
			new Notice(t('conflict.disableFailed', { name: SOURCE_NAMES[id] }));
		}
		this.syncRunning();
	}

	async runMigration(): Promise<string> {
		let result: MigrationResult;
		try {
			result = await this.migration.run();
		} catch (error) {
			console.error('Bases Enhanced: the settings were not migrated.', error);
			return t('migration.failed');
		}
		const lines = result.outcomes.map((outcome) => `${SOURCE_NAMES[outcome.id]}: ${outcome.status === 'migrated'
			? t('migration.migrated', { count: outcome.added })
			: t(`migration.${outcome.status}`)}`);
		if (result.backup) lines.push(t('migration.backup', { path: result.backup }));
		return lines.join('\n');
	}

	/** Not while Bases Visuals is on: both would write to the same Bases. */
	canApplyToBases(): boolean {
		return hasSharedVisuals(this.visuals.settings) && !this.conflictingPlugins().includes(VISUALS_ID);
	}

	planApplyToBases(): Promise<ApplyPlan> {
		return this.applying.plan();
	}

	async applyToBases(files: TFile[]): Promise<string> {
		try {
			const result = await this.applying.run(files);
			const lines = [t('apply.done', { count: result.changed.length })];
			if (result.failed.length) lines.push(t('apply.notChanged', { paths: result.failed.join(', ') }));
			if (result.backup) lines.push(t('migration.backup', { path: result.backup }));
			return lines.join('\n');
		} catch (error) {
			console.error('Bases Enhanced: the settings were not applied.', error);
			return t('apply.failed');
		}
	}

	private async offerMigration(): Promise<void> {
		const sources = await this.migration.detect();
		if (sources.some((source) => source.status === 'found')) new Notice(t('migration.offer'), 15000);
	}

	/**
	 * Starts and stops each half of the plugin. While the plugin a half comes from is on, that half
	 * waits: two plugins changing the same table and the same settings could lose data.
	 */
	private syncRunning(): void {
		if (!this.active) return;
		const conflicts = this.conflictingPlugins();
		for (const id of [...this.warned]) if (!conflicts.includes(id)) this.warned.delete(id);
		for (const id of conflicts) {
			if (this.warned.has(id)) continue;
			this.warned.add(id);
			new Notice(t('conflict.notice', { name: SOURCE_NAMES[id] }), 15000);
		}
		const register = (eventRef: EventRef) => this.registerEvent(eventRef);
		const visuals = !conflicts.includes(VISUALS_ID);
		if (visuals !== this.visualsRunning) {
			this.visualsRunning = visuals;
			if (visuals) this.enhancer.start(register);
			else this.enhancer.stop();
		}
		const utilities = !conflicts.includes(UTILITIES_ID);
		if (utilities !== this.utilitiesRunning) {
			this.utilitiesRunning = utilities;
			if (utilities) this.baseViews.start(register);
			else this.baseViews.stop();
		}
	}

	private createFeatures(): void {
		const isEnabled = (feature: keyof FeatureFlags) => this.enhanced.isEnabled(feature);
		this.baseStores = new BaseVisualStoreRepository(this.app, this.visuals);
		this.baseStores.watch((eventRef) => this.registerEvent(eventRef));
		this.popover = new ColorPopover(this.visuals);
		this.columnPopover = new ColumnPillPopover(this.app, this.visuals);
		this.rowHeights = new RowHeightManager(() => isEnabled('rowHeight'), (row) => this.enhancer.prepareRow(row), (table) => {
			const scope = this.enhancer.scopeOf(table);
			if (scope) this.enhancer.refreshColumnLayouts(scope);
		});
		const changed = (scope: HTMLElement) => {
			this.enhancer.refreshColumnLayouts(scope);
			// The table redraws with the new row height; a Base in a note is found by its scope.
			findNativeTableView(this.app, scope)?.updateVirtualDisplay?.();
			this.baseViews.forScope(scope)?.applySettings();
		};
		const supportsAuto = (scope: HTMLElement) => RowHeightManager.supportsAuto(findNativeTableView(this.app, scope));
		const controls: LayoutControls = {
			isEnabled, supportsAuto, changed,
			defaultPosition: () => this.enhanced.settings.controlPosition,
		};
		const layoutHost: ColumnLayoutHost = {
			isEnabled, supportsAuto, changed,
			inheritedAlign: (scope, propertyId) => getNativeColumnAppearance(
				this.app, scope, propertyId,
				this.baseStores.getBaseColumnAppearances(scope),
				this.baseStores.getViewColumnAppearances(scope),
			).align ?? null,
			tableConfigs: (scope) => this.tableConfigs(scope),
		};
		const openManager = (propertyIds: string[], scope?: HTMLElement, section: ManagerSection = 'pill-colors', column?: string) =>
			new BasesVisualsModal(
				this.app,
				scope ? this.baseStores.forScope(scope) : this.visuals,
				this.popover,
				propertyIds,
				section,
				scope,
				scope ? this.baseStores.propertyIdsForScope(scope, propertyIds) : undefined,
				scope ? this.baseStores.rulePropertyIdsForScope(scope, propertyIds) : undefined,
				layoutHost,
				column,
			).open();
		this.enhancer = new PillEnhancer(
			this.app,
			this.visuals,
			(propertyIds, scope) => openManager(propertyIds, scope),
			(request) => {
				this.popover.close();
				this.columnPopover.open(request);
			},
			(scope) => this.baseStores.forScope(scope),
			this.baseStores,
			{ isEnabled, rowHeights: this.rowHeights, layoutControls: controls },
		);
		this.baseViews = new BaseViewManager(this.app, this.enhanced, (menu, root, propertyId) => {
			if (!this.visualsRunning || !['alignment', 'textWrap', 'pillWrap'].some((feature) => isEnabled(feature as keyof FeatureFlags))) return;
			const scope = this.enhancer.scopeOf(root);
			if (!scope || !getNativeViewConfig(this.app, scope)) return;
			menu.addItem((item) => item
				.setTitle(t('alignment.menu'))
				.setIcon('align-center')
				.setSection('view')
				.onClick(() => openManager([propertyId], scope, 'column-layout', propertyId)));
		});
		this.flags = this.enhanced.settings.features;
		this.register(this.enhanced.subscribe(() => {
			const { features } = this.enhanced.settings;
			if (features === this.flags) return;
			this.flags = features;
			if (this.visualsRunning) this.enhancer.restart();
		}));
	}

	private tableConfigs(scope: HTMLElement): BaseViewConfig[] {
		const current = getNativeViewConfig(this.app, scope) as BaseViewConfig | null;
		const controller = this.baseViews.forScope(scope)?.controller;
		const views = controller?.query?.views?.filter((view) => view.type === 'table') ?? [];
		return current && !views.includes(current) ? [current, ...views] : views;
	}

	private pluginFolder(): string {
		return this.manifest.dir ?? `${this.app.vault.configDir}/plugins/${this.manifest.id}`;
	}

	private createMigration(): Migration {
		return new Migration(this.app, {
			folder: this.pluginFolder(),
			currentText: () => JSON.stringify(this.data(), null, 2),
			visuals: () => this.data().visuals,
			enhanced: () => this.enhanced.settings,
			save: async (visuals, enhanced: EnhancedSettings) => {
				if (visuals) this.visuals.replace(visuals);
				this.enhanced.update(enhanced);
				await this.save();
			},
		});
	}

	private data(): { version: number; visuals: Record<string, unknown>; enhanced: Record<string, unknown> } & Record<string, unknown> {
		return {
			...this.stored,
			version: DATA_VERSION,
			enhanced: serializeEnhancedSettings(this.enhanced.settings),
			visuals: SettingsStore.persistenceSnapshot(
				SettingsStore.compactForPersistence(this.visuals.settings),
			) as unknown as Record<string, unknown>,
		};
	}

	/** One write at a time, each with everything known when it starts. */
	private save(): Promise<void> {
		const write = this.writes.then(() => this.saveData(this.data()));
		this.writes = write.catch(() => undefined);
		return write;
	}
}
