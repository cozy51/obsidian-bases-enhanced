import { t } from '../i18n';
import { App, Modal } from 'obsidian';
import { SettingsStore } from '../settings/settings-store';
import { ColorPopover } from '../visuals/colors/color-popover';
import { PillColorManagerView } from '../visuals/colors/pill-color-manager';
import { RuleManagerView } from '../visuals/conditional-formatting/rule-manager';
import { getNativePropertyDisplayName } from '../compatibility/native-table-view';
import { displayPropertyName } from '../visuals/colors/color-popover';
import { ColumnLayoutView, type ColumnLayoutHost } from '../visuals/alignment/column-layout-view';
import type { Feature } from '../settings/enhanced-settings';
import { findUnusedOptions } from '../visuals/pills/unused-options';

export type ManagerSection = 'pill-colors' | 'conditional-formatting' | 'column-layout';

export class BasesVisualsModal extends Modal {
	private activeView: PillColorManagerView | RuleManagerView | ColumnLayoutView | null = null;
	private section: ManagerSection;
	private basePropertyIds: ReadonlySet<string> | undefined;
	private baseRulePropertyIds: ReadonlySet<string> | undefined;
	private propertyScopeRevision = 0;
	private propertyScopeLoading: boolean;

	constructor(
		app: App,
		private readonly store: SettingsStore,
		private readonly popover: ColorPopover,
		private readonly priorityProperties: string[] = [],
		initialSection: ManagerSection = 'pill-colors',
		private readonly tableScope?: HTMLElement,
		private readonly propertyIdsPromise?: Promise<ReadonlySet<string>>,
		private readonly rulePropertyIdsPromise?: Promise<ReadonlySet<string>>,
		private readonly layoutHost?: ColumnLayoutHost,
		private readonly initialColumn?: string,
	) {
		super(app);
		const sections = this.sections();
		this.section = sections.includes(initialSection) ? initialSection : sections[0] ?? initialSection;
		this.basePropertyIds = tableScope ? new Set() : undefined;
		this.baseRulePropertyIds = tableScope ? new Set(priorityProperties) : undefined;
		this.propertyScopeLoading = Boolean(propertyIdsPromise);
	}

	onOpen(): void {
		this.modalEl.addClass('bpc-visuals-modal');
		this.setTitle(t('toolbar.formatTitle'));
		this.render();
		const revision = ++this.propertyScopeRevision;
		void this.propertyIdsPromise?.then((propertyIds) => {
			if (revision !== this.propertyScopeRevision || !this.modalEl.isConnected) return;
			this.basePropertyIds = propertyIds;
			this.propertyScopeLoading = false;
			this.render();
		});
		void this.rulePropertyIdsPromise?.then((propertyIds) => {
			if (revision !== this.propertyScopeRevision || !this.modalEl.isConnected) return;
			this.baseRulePropertyIds = propertyIds;
			this.render();
		});
	}

	onClose(): void {
		this.activeView?.unmount();
		this.activeView = null;
		this.popover.close();
		this.propertyScopeRevision += 1;
		this.contentEl.empty();
	}

	private render(): void {
		this.activeView?.unmount();
		this.activeView = null;
		this.contentEl.empty();

		const tabs = this.contentEl.createDiv('bpc-visuals-tabs');
		tabs.setAttribute('role', 'tablist');
		tabs.setAttribute('aria-label', t('manager.aria'));
		const visibleOptions = this.basePropertyIds
			? this.store.allOptions().filter((option) => this.basePropertyIds?.has(option.propertyId))
			: this.store.allOptions();
		const sections = this.sections();
		if (sections.includes('pill-colors')) this.createTab(
			tabs,
			'pill-colors',
			this.propertyScopeLoading ? t('manager.pillColors') : t('manager.pillColorsCount', { count: visibleOptions.length }),
		);
		if (sections.includes('conditional-formatting')) this.createTab(tabs, 'conditional-formatting', t('manager.rulesCount', { count: this.store.settings.rules.length + this.store.settings.scaleRules.length }));

		if (sections.includes('column-layout')) this.createTab(tabs, 'column-layout', t('alignment.tab'));

		const panel = this.contentEl.createDiv('bpc-visuals-panel');
		panel.setAttribute('role', 'tabpanel');
		if (this.section === 'pill-colors') {
			if (this.propertyScopeLoading) {
				panel.createDiv({ text: t('manager.loading'), cls: 'bpc-empty-state' });
				return;
			}
			this.activeView = new PillColorManagerView(
				this.app,
				this.store,
				this.popover,
				true,
				(propertyId) => this.tableScope
					? getNativePropertyDisplayName(this.app, this.tableScope, propertyId) ?? displayPropertyName(propertyId)
					: displayPropertyName(propertyId),
				this.tableScope
					? () => findUnusedOptions(
						this.app,
						this.tableScope!,
						visibleOptions,
						this.store.allKnownProperties().filter((propertyId) =>
							this.basePropertyIds?.has(propertyId) ?? true),
						Object.fromEntries(this.store.allKnownProperties().map(propertyId => [propertyId, this.store.getDeclaredOptions(propertyId)])),
					)
					: undefined,
				this.basePropertyIds,
			);
		} else if (this.section === 'column-layout' && this.layoutHost && this.tableScope) {
			this.activeView = new ColumnLayoutView(this.app, this.tableScope, this.store, this.layoutHost, this.initialColumn);
		} else {
			this.activeView = new RuleManagerView(
				this.app,
				this.store,
				this.priorityProperties,
				true,
				this.baseRulePropertyIds,
				this.tableScope,
			);
		}
		this.activeView.mount(panel);
	}

	private sections(): ManagerSection[] {
		const enabled = (feature: Feature) => this.layoutHost?.isEnabled(feature) ?? true;
		const sections: ManagerSection[] = [];
		if (enabled('pillColors')) sections.push('pill-colors');
		if (enabled('conditionalFormatting')) sections.push('conditional-formatting');
		if (this.layoutHost && this.tableScope && (enabled('alignment') || enabled('textWrap') || enabled('pillWrap'))) {
			sections.push('column-layout');
		}
		return sections;
	}

	private createTab(container: HTMLElement, section: ManagerSection, label: string): void {
		const tab = container.createEl('button', {
			text: label,
			cls: 'bpc-visuals-tab',
			attr: { type: 'button', role: 'tab' },
		});
		const active = section === this.section;
		tab.classList.toggle('is-active', active);
		tab.setAttribute('aria-selected', String(active));
		tab.tabIndex = active ? 0 : -1;
		tab.addEventListener('click', () => {
			if (this.section === section) return;
			this.section = section;
			this.render();
		});
		tab.addEventListener('keydown', (event) => {
			if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
			event.preventDefault();
			const tabs = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
			const current = tabs.indexOf(tab);
			const offset = event.key === 'ArrowRight' ? 1 : -1;
			const next = tabs[(current + offset + tabs.length) % tabs.length];
			next?.click();
			this.contentEl.querySelector<HTMLButtonElement>('.bpc-visuals-tab.is-active')?.focus();
		});
	}
}
