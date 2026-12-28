import { Notice, setIcon, type App } from 'obsidian';
import type { BaseViewConfig } from '../../compatibility/base-controller';
import { columnKind, type ColumnKind } from '../../compatibility/column-kind';
import {
	getNativeColumnHeaders,
	getNativePropertyDisplayName,
	getNativeViewConfig,
} from '../../compatibility/native-table-view';
import { t, type TranslationKey } from '../../i18n';
import {
	readViewSettings,
	resetColumnLayouts,
	resetViewLayout,
	setColumnLayouts,
	setRowHeight,
	type ColumnLayout,
	type ColumnLayoutKey,
} from '../../settings/view-settings';
import type { Feature } from '../../settings/enhanced-settings';
import type { SettingsStore } from '../../settings/settings-store';
import { bindRadioGroup } from '../../ui/radio-group';

export interface ColumnLayoutHost {
	isEnabled(feature: Feature): boolean;
	/** The alignment a column has from Bases Visuals, which counts until one is chosen here. */
	inheritedAlign(scope: HTMLElement, propertyId: string): 'left' | 'center' | 'right' | null;
	/** Every table view of the Base, the shown one included. */
	tableConfigs(scope: HTMLElement): BaseViewConfig[];
	supportsAuto(scope: HTMLElement): boolean;
	/** The settings changed: apply them to the table. */
	changed(scope: HTMLElement): void;
}

type Target = 'selected' | 'all' | ColumnKind;
type Value = string;

interface Row {
	key: ColumnLayoutKey | 'wrapPills';
	label: TranslationKey;
	feature: Feature;
	options: Array<{ value: Value; label: TranslationKey; icon?: string }>;
}

const ROWS: readonly Row[] = [
	{
		key: 'align', label: 'alignment.horizontal', feature: 'alignment',
		options: [
			{ value: 'default', label: 'common.default' },
			{ value: 'left', label: 'column.alignLeft', icon: 'align-left' },
			{ value: 'center', label: 'column.alignCenter', icon: 'align-center' },
			{ value: 'right', label: 'column.alignRight', icon: 'align-right' },
		],
	},
	{
		key: 'valign', label: 'alignment.vertical', feature: 'alignment',
		options: [
			{ value: 'default', label: 'common.default' },
			{ value: 'top', label: 'alignment.top', icon: 'align-vertical-justify-start' },
			{ value: 'middle', label: 'alignment.middle', icon: 'align-vertical-justify-center' },
			{ value: 'bottom', label: 'alignment.bottom', icon: 'align-vertical-justify-end' },
		],
	},
	{
		key: 'headerAlign', label: 'alignment.header', feature: 'alignment',
		options: [
			{ value: 'default', label: 'common.default' },
			{ value: 'left', label: 'column.alignLeft', icon: 'align-left' },
			{ value: 'center', label: 'column.alignCenter', icon: 'align-center' },
			{ value: 'right', label: 'column.alignRight', icon: 'align-right' },
		],
	},
	{
		key: 'textWrap', label: 'wrap.text', feature: 'textWrap',
		options: [
			{ value: 'default', label: 'common.default' },
			{ value: 'nowrap', label: 'wrap.oneLine' },
			{ value: 'wrap', label: 'wrap.full' },
		],
	},
	{
		key: 'pillTextWrap', label: 'wrap.pillText', feature: 'textWrap',
		options: [{ value: 'false', label: 'common.default' }, { value: 'true', label: 'wrap.full' }],
	},
	{
		key: 'wrapPills', label: 'wrap.pills', feature: 'pillWrap',
		options: [{ value: 'false', label: 'common.default' }, { value: 'true', label: 'wrap.lines' }],
	},
];

const TARGETS: ReadonlyArray<{ value: Target; label: TranslationKey }> = [
	{ value: 'selected', label: 'alignment.targetSelected' },
	{ value: 'all', label: 'alignment.targetAll' },
	{ value: 'number', label: 'alignment.targetNumber' },
	{ value: 'text', label: 'alignment.targetText' },
	{ value: 'list', label: 'alignment.targetList' },
];

/** Where values and headings stand in their cells and how text wraps, for one or many columns. */
export class ColumnLayoutView {
	private container: HTMLElement | null = null;
	private target: Target = 'selected';
	private readonly selected: Set<string>;

	constructor(
		private readonly app: App,
		private readonly scope: HTMLElement,
		private readonly store: SettingsStore,
		private readonly host: ColumnLayoutHost,
		initialColumn?: string,
	) {
		const columns = this.columns();
		const first = initialColumn && columns.includes(initialColumn) ? initialColumn : columns[0];
		this.selected = new Set(first ? [first] : []);
	}

	mount(container: HTMLElement): void {
		this.container = container;
		this.render();
	}

	unmount(): void {
		this.container?.replaceChildren();
		this.container = null;
	}

	private render(): void {
		const { container } = this;
		if (!container) return;
		const focus = (container.ownerDocument.activeElement as HTMLElement | null)?.dataset.beFocus;
		container.replaceChildren();
		const root = container.createDiv('be-column-layout');
		const config = this.config();
		const columns = this.columns();
		if (!config || !columns.length) {
			root.createDiv({ cls: 'bpc-empty-state', text: t('alignment.noColumns') });
			return;
		}
		this.renderTargets(root, columns);
		const targets = this.targets();
		const rows = root.createDiv('be-column-layout__rows');
		for (const row of ROWS) if (this.host.isEnabled(row.feature)) this.renderRow(rows, row, targets);
		this.renderHeightNote(root, config, targets);
		this.renderActions(root, config, targets);
		if (focus) root.querySelector<HTMLElement>(`[data-be-focus="${CSS.escape(focus)}"]`)?.focus();
	}

	private renderTargets(root: HTMLElement, columns: string[]): void {
		const section = root.createDiv('be-column-layout__targets');
		const label = section.createEl('label', { cls: 'be-column-layout__target' });
		label.createSpan({ text: t('alignment.applyTo') });
		const select = label.createEl('select', { cls: 'dropdown' });
		select.dataset.beFocus = 'target';
		for (const { value, label: key } of TARGETS) select.createEl('option', { value, text: t(key) });
		select.value = this.target;
		select.addEventListener('change', () => {
			this.target = select.value as Target;
			this.render();
		});
		if (this.target !== 'selected') {
			const names = this.targets().map((propertyId) => this.name(propertyId));
			section.createDiv({
				cls: 'be-column-layout__names',
				text: names.length ? names.join(t('alignment.separator')) : t('alignment.noMatch'),
			});
			return;
		}
		const list = section.createDiv('be-column-layout__columns');
		list.setAttribute('role', 'group');
		list.setAttribute('aria-label', t('alignment.columns'));
		for (const propertyId of columns) {
			const active = this.selected.has(propertyId);
			const chip = list.createEl('button', {
				cls: 'be-column-layout__column',
				text: this.name(propertyId),
				attr: { type: 'button', 'aria-pressed': String(active) },
			});
			chip.dataset.beFocus = `column:${propertyId}`;
			chip.addEventListener('click', () => {
				if (active) this.selected.delete(propertyId);
				else this.selected.add(propertyId);
				this.render();
			});
		}
	}

	private renderRow(root: HTMLElement, row: Row, targets: string[]): void {
		const element = root.createDiv('be-column-layout__row');
		element.createDiv({ cls: 'be-column-layout__label', text: t(row.label) });
		const group = element.createDiv('be-segments');
		group.setAttribute('role', 'radiogroup');
		group.setAttribute('aria-label', t(row.label));
		const values = new Set(targets.map((propertyId) => this.valueOf(row.key, propertyId)));
		const current = values.size === 1 ? [...values][0] : null;
		const buttons = row.options.map((option) => {
			const button = group.createEl('button', {
				cls: 'be-segments__option',
				attr: { type: 'button', role: 'radio', 'aria-checked': String(option.value === current) },
			});
			button.dataset.beFocus = `${row.key}:${option.value}`;
			button.disabled = targets.length === 0;
			if (option.icon) setIcon(button.createSpan('be-segments__icon'), option.icon);
			button.createSpan({ text: t(option.label) });
			button.addEventListener('click', () => this.apply(row.key, option.value, targets));
			return button;
		});
		bindRadioGroup(group, buttons);
		if (current === null) {
			for (const button of buttons) button.setAttribute('aria-checked', 'false');
			if (values.size > 1) element.createDiv({ cls: 'be-column-layout__mixed', text: t('alignment.mixed') });
		}
	}

	/** Text shown in full needs room: a row of one line would cut it off. */
	private renderHeightNote(root: HTMLElement, config: BaseViewConfig, targets: string[]): void {
		if (!this.host.isEnabled('rowHeight') || readViewSettings(config).rowHeight.mode === 'auto') return;
		const wraps = targets.some((propertyId) =>
			this.valueOf('textWrap', propertyId) === 'wrap' ||
			this.valueOf('pillTextWrap', propertyId) === 'true' ||
			this.valueOf('wrapPills', propertyId) === 'true');
		if (!wraps || !this.host.supportsAuto(this.scope)) return;
		const note = root.createDiv('be-column-layout__note');
		note.createSpan({ text: t('wrap.heightNote') });
		const button = note.createEl('button', { text: t('wrap.useAutoHeight'), attr: { type: 'button' } });
		button.addEventListener('click', () => this.save(setRowHeight(config, 'auto')));
	}

	private renderActions(root: HTMLElement, config: BaseViewConfig, targets: string[]): void {
		const actions = root.createDiv('be-column-layout__actions');
		const action = (key: TranslationKey, disabled: boolean, run: () => void) => {
			const button = actions.createEl('button', { text: t(key), attr: { type: 'button' } });
			button.dataset.beFocus = key;
			button.disabled = disabled;
			button.addEventListener('click', run);
		};
		action('alignment.resetColumns', targets.length === 0, () => {
			const saved = resetColumnLayouts(config, targets);
			if (saved) this.resetWrapPills(targets);
			this.save(saved);
		});
		action('alignment.resetView', false, () => {
			const saved = resetViewLayout(config);
			if (saved) this.resetWrapPills(this.columns());
			this.save(saved);
		});
		const views = this.host.tableConfigs(this.scope);
		if (views.length > 1) {
			action('alignment.copyToViews', targets.length === 0, () => {
				const { columns } = readViewSettings(config);
				let saved = true;
				for (const view of views) {
					if (view === config) continue;
					for (const propertyId of targets) {
						saved = resetColumnLayouts(view, [propertyId]) && saved;
						const layout = columns[propertyId];
						if (layout) saved = setColumnLayouts(view, [propertyId], layout, () => true) && saved;
					}
				}
				this.save(saved);
				if (saved) new Notice(t('alignment.copied', { count: views.length - 1 }));
			});
		}
	}

	private apply(key: Row['key'], value: Value, targets: string[]): void {
		const config = this.config();
		if (!config || !targets.length) return;
		if (key === 'wrapPills') {
			for (const propertyId of targets) this.store.setWrapPills(propertyId, value === 'true');
			this.save(true);
			return;
		}
		const change = { [key]: key === 'pillTextWrap' ? value === 'true' : value } as ColumnLayout;
		this.save(setColumnLayouts(config, targets, change, (propertyId, changed) =>
			(changed === 'align' || changed === 'headerAlign') && this.host.inheritedAlign(this.scope, propertyId) !== null));
	}

	private resetWrapPills(propertyIds: string[]): void {
		for (const propertyId of propertyIds) {
			if (this.store.getWrapPills(propertyId)) this.store.setWrapPills(propertyId, false);
		}
	}

	private save(saved: boolean): void {
		if (!saved) new Notice(t('view.newerVersion'));
		this.host.changed(this.scope);
		this.render();
	}

	private valueOf(key: Row['key'], propertyId: string): Value {
		if (key === 'wrapPills') return String(this.store.getWrapPills(propertyId));
		const layout = readViewSettings(this.config()).columns[propertyId] ?? {};
		if (key === 'pillTextWrap') return String(layout.pillTextWrap === true);
		const value = layout[key];
		if (value === undefined && (key === 'align' || key === 'headerAlign')) {
			return this.host.inheritedAlign(this.scope, propertyId) ?? 'default';
		}
		return value ?? 'default';
	}

	private config(): BaseViewConfig | null {
		return getNativeViewConfig(this.app, this.scope) as BaseViewConfig | null;
	}

	private columns(): string[] {
		return [...new Set(getNativeColumnHeaders(this.app, this.scope).map((header) => header.propertyId))];
	}

	private targets(): string[] {
		const columns = this.columns();
		if (this.target === 'all') return columns;
		if (this.target === 'selected') return columns.filter((propertyId) => this.selected.has(propertyId));
		return columns.filter((propertyId) => columnKind(this.app, this.scope, propertyId) === this.target);
	}

	private name(propertyId: string): string {
		return getNativePropertyDisplayName(this.app, this.scope, propertyId)
			?? propertyId.replace(/^(?:note|file|formula)\./, '');
	}
}
