import { Notice, type App } from 'obsidian';
import type { BaseViewConfig } from '../../compatibility/base-controller';
import { getNativeViewConfig } from '../../compatibility/native-table-view';
import { t } from '../../i18n';
import { CONTROL_POSITIONS, type ControlPosition, type Feature } from '../../settings/enhanced-settings';
import {
	MAX_ROW_HEIGHT,
	MIN_ROW_HEIGHT,
	readViewSettings,
	ROW_HEIGHT_MODES,
	setPagination,
	setRowHeight,
	type RowHeightMode,
} from '../../settings/view-settings';
import { bindRadioGroup, selectRadio } from '../../ui/radio-group';

/** What the Layout panel needs to know about the row height and the pages. */
export interface LayoutControls {
	isEnabled(feature: Feature): boolean;
	supportsAuto(scope: HTMLElement): boolean;
	defaultPosition(): ControlPosition;
	changed(scope: HTMLElement): void;
}

const MODE_LABELS = { default: 'common.default', fixed: 'rowHeight.fixed', auto: 'rowHeight.auto' } as const;
const POSITION_LABELS = { top: 'pagination.top', bottom: 'pagination.bottom', both: 'pagination.both' } as const;

/**
 * Standard, fixed or automatic row height. Returns a function that selects the standard mode, for
 * when a standard height is chosen elsewhere in the panel.
 */
export function renderRowHeightMode(
	container: HTMLElement,
	standardOptions: HTMLElement,
	app: App,
	scope: HTMLElement,
	controls: LayoutControls,
): () => void {
	const config = getNativeViewConfig(app, scope);
	if (!config || !controls.isEnabled('rowHeight')) return () => undefined;
	const { rowHeight } = readViewSettings(config);
	const group = container.createDiv('be-segments');
	container.insertBefore(group, standardOptions);
	group.setAttribute('role', 'radiogroup');
	group.setAttribute('aria-label', t('rowHeight.mode'));

	const fixed = container.createEl('label', { cls: 'be-layout-field' });
	fixed.createSpan({ text: t('rowHeight.pixels') });
	const input = fixed.createEl('input', {
		type: 'number',
		attr: { min: String(MIN_ROW_HEIGHT), max: String(MAX_ROW_HEIGHT), step: '1' },
	});
	input.value = String(rowHeight.px);
	const note = container.createDiv({ cls: 'be-layout-note', text: t('rowHeight.autoNote') });

	const show = (mode: RowHeightMode) => {
		standardOptions.hidden = mode !== 'default';
		fixed.hidden = mode !== 'fixed';
		note.hidden = mode !== 'auto';
	};
	const save = (mode: RowHeightMode, px?: number) => {
		report(setRowHeight(config, mode, px));
		show(mode);
		controls.changed(scope);
	};
	const buttons = ROW_HEIGHT_MODES.map((mode) => {
		const button = group.createEl('button', {
			cls: 'be-segments__option',
			text: t(MODE_LABELS[mode]),
			attr: { type: 'button', role: 'radio', 'aria-checked': String(mode === rowHeight.mode) },
		});
		if (mode === 'auto' && !controls.supportsAuto(scope)) {
			button.disabled = true;
			button.title = t('rowHeight.autoUnavailable');
		}
		button.addEventListener('click', () => save(mode, mode === 'fixed' ? Number(input.value) : undefined));
		return button;
	});
	bindRadioGroup(group, buttons);
	input.addEventListener('change', () => {
		save('fixed', input.value === '' ? undefined : Number(input.value));
		input.value = String(readViewSettings(config).rowHeight.px);
	});
	show(rowHeight.mode);
	return () => {
		if (readViewSettings(config).rowHeight.mode === 'default') return;
		save('default');
		selectRadio(buttons, buttons[0]);
	};
}

/** Pages on or off, how many results a page has, and where the controls are. */
export function renderPagination(container: HTMLElement, app: App, scope: HTMLElement, controls: LayoutControls): void {
	const config = getNativeViewConfig(app, scope) as BaseViewConfig | null;
	if (!config?.setLimit || !config.getLimit || !controls.isEnabled('pagination')) return;
	const section = container.createDiv('bpc-layout-section be-layout-pagination');
	section.createDiv({ cls: 'bpc-layout-section__label', text: t('pagination.title') });

	const toggle = section.createEl('label', { cls: 'be-layout-field' });
	toggle.createSpan({ text: t('pagination.use') });
	const enabled = toggle.createEl('input', { type: 'checkbox' });
	enabled.checked = readViewSettings(config).pagination.enabled;

	const size = section.createEl('label', { cls: 'be-layout-field' });
	size.createSpan({ text: t('pagination.pageSize') });
	const limit = size.createEl('input', { type: 'number', attr: { min: '0', step: '1', placeholder: t('pagination.allResults') } });
	const current = config.getLimit();
	limit.value = current > 0 ? String(current) : '';

	const place = section.createEl('label', { cls: 'be-layout-field' });
	place.createSpan({ text: t('pagination.position') });
	const position = place.createEl('select', { cls: 'dropdown' });
	position.createEl('option', {
		value: '',
		text: t('pagination.followSetting', { position: t(POSITION_LABELS[controls.defaultPosition()]) }),
	});
	for (const value of CONTROL_POSITIONS) position.createEl('option', { value, text: t(POSITION_LABELS[value]) });
	position.value = readViewSettings(config).pagination.position ?? '';
	section.createDiv({ cls: 'be-layout-note', text: t('pagination.limitNote') });

	enabled.addEventListener('change', () => {
		report(setPagination(config, { enabled: enabled.checked }));
		controls.changed(scope);
	});
	position.addEventListener('change', () => {
		report(setPagination(config, { position: (position.value || null) as ControlPosition | null }));
		controls.changed(scope);
	});
	limit.addEventListener('change', () => {
		const value = Math.max(0, Math.floor(Number(limit.value) || 0));
		limit.value = value > 0 ? String(value) : '';
		config.setLimit?.(value);
		controls.changed(scope);
	});
}

function report(saved: boolean): void {
	if (!saved) new Notice(t('view.newerVersion'));
}
