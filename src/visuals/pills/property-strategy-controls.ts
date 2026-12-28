import { contractLabel } from '../../i18n/labels';
import { t } from '../../i18n';
import { managePopover, positionBoundedPopover } from '../../ui/popover-lifecycle';
import { setIcon } from 'obsidian';
import { palettePresetName, paletteTemplate, resolvePreset } from '@gabrielbacha/bases-contract';
import { strategyLabel } from '@gabrielbacha/bases-contract';
import { SettingsStore } from '../../settings/settings-store';
import { type PropertyStrategyMode } from '../../settings/types';
import type { PillStyle } from '../../settings/types';

export const PILL_STYLES: Array<{
	value: PillStyle;
	label: string;
	detail: string;
}> = [
	{ value: 'soft', get label() { return t('pill.soft'); }, get detail() { return t('pill.softDetail'); } },
	{ value: 'solid', get label() { return t('pill.solid'); }, get detail() { return t('pill.solidDetail'); } },
	{ value: 'outline', get label() { return t('pill.outline'); }, get detail() { return t('pill.outlineDetail'); } },
];

export const STRATEGIES: Array<{
	value: PropertyStrategyMode;
	label: string;
	detail: string;
}> = [
	{ value: 'smart', get label() { return t('pill.smart'); }, get detail() { return t('pill.smartDetail'); } },
	{ value: 'distinct', get label() { return t('pill.distinct'); }, get detail() { return t('pill.distinctDetail'); } },
	{ value: 'single', get label() { return t('pill.single'); }, get detail() { return t('pill.singleDetail'); } },
	{ value: 'neutral', get label() { return t('pill.neutral'); }, get detail() { return t('pill.neutralDetail'); } },
	{ value: 'off', get label() { return t('pill.off'); }, get detail() { return t('pill.offDetail'); } },
];

export function renderPropertyStrategyControls(
	container: HTMLElement,
	store: SettingsStore,
	propertyId: string,
	displayName: string,
	onChange?: () => void,
): void {
	const wrapper = container.createDiv('bpc-property-strategy');
	const currentStyle = store.getPropertyStyle(propertyId);
	const inferred = store.getInferredPropertyStrategy(propertyId, displayName);
	const explicit = store.getExplicitPropertyStrategy(propertyId);
	const currentMode = explicit?.mode ?? 'smart';
	const paletteId = store.getPaletteTemplateId();
	const effective = store.getPropertyStrategy(propertyId, displayName);
	const singlePresetColor = effective.mode === 'single' && effective.preset
		? resolvePreset(effective.preset, paletteId).dot
		: resolvePreset(explicit?.preset ?? 'peter-river', paletteId).dot;

	// Row 1: Pill style
	const styleRow = wrapper.createDiv('bpc-property-strategy__row');
	const styleText = styleRow.createDiv('bpc-property-strategy__text');
	styleText.createEl('strong', { text: t('pill.style') });
	const styleSubtext = styleText.createSpan({
		text: ({ soft: t('pill.softDetail'), solid: t('pill.solidDetail'), outline: t('pill.outlineDetail') })[currentStyle],
		cls: 'setting-item-description',
	});

	renderDropdown({
		container: styleRow,
		ariaLabel: t('pill.styleFor', { name: displayName }),
		currentValue: currentStyle,
		items: PILL_STYLES,
		renderSample: (sample, value) => {
			sample.classList.add('bpc-pill-style-option__sample');
			const mini = sample.createSpan(`bpc-pill-preview-mini mod-${value}`);
			mini.textContent = t('pill.sample');
		},
		onSelect: (value) => {
			store.setPropertyStyle(propertyId, value);
			styleSubtext.textContent = ({ soft: t('pill.softDetail'), solid: t('pill.solidDetail'), outline: t('pill.outlineDetail') })[value];
			commitExplicitChange(store, onChange);
		},
	});

	// Row 2: Pill wrapping
	const wrapRow = wrapper.createEl('label', { cls: 'bpc-property-strategy__row bpc-property-strategy__toggle' });
	const wrapText = wrapRow.createDiv('bpc-property-strategy__text');
	wrapText.createEl('strong', { text: t('pill.wrap') });
	wrapText.createSpan({
		text: t('pill.wrapDetail'),
		cls: 'setting-item-description',
	});
	const wrapInput = wrapRow.createEl('input', {
		type: 'checkbox',
		attr: { 'aria-label': t('pill.wrapFor', { name: displayName }) },
	});
	wrapInput.checked = store.getWrapPills(propertyId);
	wrapInput.addEventListener('change', () => {
		store.setWrapPills(propertyId, wrapInput.checked);
		commitExplicitChange(store, onChange);
	});

	// Row 3: Color strategy
	const strategyRow = wrapper.createDiv('bpc-property-strategy__row');
	const strategyText = strategyRow.createDiv('bpc-property-strategy__text');
	strategyText.createEl('strong', { text: t('pill.strategy') });
	const strategySubtextEl = strategyText.createSpan({
		text: currentMode === 'smart'
			? t('pill.smartWith', { strategy: contractLabel(strategyLabel(inferred)) })
			: (STRATEGIES.find((s) => s.value === currentMode)?.label ?? t('pill.smart')),
		cls: 'setting-item-description',
	});

	const strategyItems = STRATEGIES.map((s) => ({
		...s,
		detail: s.value === 'smart'
			? t('pill.autoWith', { strategy: contractLabel(strategyLabel(inferred)) })
			: s.detail,
	}));

	renderDropdown({
		container: strategyRow,
		ariaLabel: t('pill.strategyFor', { name: displayName }),
		currentValue: currentMode,
		items: strategyItems,
		renderSample: (sample, value) => {
			sample.classList.add('bpc-strategy-option__sample');
			renderStrategySample(sample, value, singlePresetColor);
		},
		onSelect: (value) => {
			const nextExplicit = value === 'smart' ? undefined : {
				mode: value,
				...(value === 'single' ? { preset: store.getExplicitPropertyStrategy(propertyId)?.preset ?? 'peter-river' } : {}),
			};
			store.setPropertyStrategy(propertyId, nextExplicit);
			strategySubtextEl.textContent = value === 'smart'
				? t('pill.smartWith', { strategy: contractLabel(strategyLabel(inferred)) })
				: (STRATEGIES.find((s) => s.value === value)?.label ?? t('pill.smart'));
			paletteContainer.hidden = value !== 'single';
			commitExplicitChange(store, onChange);
		},
	});

	// Swatches for single color
	const paletteContainer = wrapper.createDiv('bpc-property-strategy__palette-container');
	paletteContainer.hidden = currentMode !== 'single';
	const palette = paletteContainer.createDiv('bpc-property-strategy__palette');
	palette.setAttribute('role', 'group');
	palette.setAttribute('aria-label', t('pill.singleFor', { name: displayName }));
	const selectedColor = explicit?.mode === 'single' && explicit.preset
		? resolvePreset(explicit.preset, paletteId).dot
		: resolvePreset('peter-river', paletteId).dot;
	for (const [index, entry] of paletteTemplate(paletteId).colors.entries()) {
		const presetName = palettePresetName(paletteId, index);
		const color = resolvePreset(presetName, paletteId);
		const swatch = palette.createEl('button', {
			cls: 'bpc-property-strategy__swatch',
			attr: { type: 'button', 'aria-label': contractLabel(color.label), 'aria-pressed': String(selectedColor === color.dot) },
		});
		swatch.title = `${contractLabel(color.label)} · ${entry.hex}`;
		swatch.style.setProperty('--bpc-swatch', color.dot);
		swatch.addEventListener('click', () => {
			store.setPropertyStrategy(propertyId, { mode: 'single', preset: presetName });
			for (const s of palette.querySelectorAll<HTMLButtonElement>('.bpc-property-strategy__swatch')) {
				s.setAttribute('aria-pressed', String(s === swatch));
			}
			commitExplicitChange(store, onChange);
		});
	}
}

interface DropdownItem<T> {
	value: T;
	label: string;
	detail: string;
}

function renderDropdown<T extends string>(options: {
	container: HTMLElement;
	ariaLabel: string;
	currentValue: T;
	items: Array<DropdownItem<T>>;
	renderSample: (sampleEl: HTMLElement, value: T) => void;
	onSelect: (value: T) => void;
}): void {
	const picker = options.container.createDiv('bpc-custom-dropdown');
	let activeValue = options.currentValue;
	const selectedItem = options.items.find((item) => item.value === activeValue) ?? options.items[0];

	const trigger = picker.createEl('button', {
		cls: 'bpc-custom-dropdown__trigger',
		attr: {
			type: 'button',
			'aria-haspopup': 'listbox',
			'aria-expanded': 'false',
			'aria-label': options.ariaLabel,
		},
	});

	const triggerSample = trigger.createSpan('bpc-custom-dropdown__trigger-sample');
	if (selectedItem) {
		options.renderSample(triggerSample, selectedItem.value);
	}

	const triggerText = trigger.createSpan('bpc-custom-dropdown__trigger-text');
	const triggerTitle = triggerText.createEl('strong', { text: selectedItem?.label ?? '' });

	const chevron = trigger.createSpan('bpc-custom-dropdown__chevron');
	setIcon(chevron, 'chevron-down');

	const doc = picker.ownerDocument;
	const menu = doc.body.createDiv('bpc-custom-dropdown__menu');
	menu.hidden = true;
	menu.setAttribute('role', 'listbox');
	menu.setAttribute('aria-label', options.ariaLabel);
	menu.remove();

	const optionEntries: Array<{
		button: HTMLButtonElement;
		item: DropdownItem<T>;
		check: HTMLSpanElement;
	}> = [];

	for (const item of options.items) {
		const isSelected = item.value === activeValue;
		const button = menu.createEl('button', {
			cls: `bpc-custom-dropdown__option mod-${item.value}${isSelected ? ' is-selected' : ''}`,
			attr: {
				type: 'button',
				role: 'option',
				'aria-selected': String(isSelected),
				'data-value': item.value,
			},
		});

		const sample = button.createSpan('bpc-custom-dropdown__option-sample');
		options.renderSample(sample, item.value);

		const copy = button.createSpan('bpc-custom-dropdown__option-copy');
		copy.createEl('strong', { text: item.label });
		copy.createSpan({ text: item.detail });

		const check = button.createSpan('bpc-custom-dropdown__option-check');
		if (isSelected) setIcon(check, 'check');

		button.addEventListener('pointerdown', (event) => {
			// The listbox lives at document level. Keep Obsidian's native menu
			// dismissal handlers from consuming the activation before click.
			event.stopPropagation();
		});
		button.addEventListener('click', (event) => {
			event.preventDefault();
			event.stopPropagation();
			activeValue = item.value;
			updateVisualSelection(item.value);
			closeDropdown();
			options.onSelect(item.value);
		});

		optionEntries.push({ button, item, check });
	}

	const updateVisualSelection = (newValue: T) => {
		const newSelectedItem = options.items.find((item) => item.value === newValue);
		if (newSelectedItem) {
			triggerSample.empty();
			options.renderSample(triggerSample, newSelectedItem.value);
			triggerTitle.textContent = newSelectedItem.label;
		}

		for (const entry of optionEntries) {
			const isSel = entry.item.value === newValue;
			entry.button.setAttribute('aria-selected', String(isSel));
			if (isSel) {
				entry.button.classList.add('is-selected');
				entry.check.empty();
				setIcon(entry.check, 'check');
			} else {
				entry.button.classList.remove('is-selected');
				entry.check.empty();
			}
		}
	};

	let floatingCleanup: (() => void) | null = null;
	const closeDropdown = (restoreFocus = false) => {
		if (menu.hidden) return;
		floatingCleanup?.(); floatingCleanup = null;
		menu.hidden = true;
		menu.remove();
		picker.classList.remove('is-open');
		trigger.setAttribute('aria-expanded', 'false');
		doc.removeEventListener('pointerdown', onPointerDown, true);
		doc.removeEventListener('keydown', onKeyDown);
		if (restoreFocus) trigger.focus();
	};

	const onPointerDown = (event: PointerEvent) => {
		if (!menu.contains(event.target as Node) && !trigger.contains(event.target as Node)) {
			closeDropdown();
		}
	};

	const onKeyDown = (event: KeyboardEvent) => {
		if (event.key === 'Escape') {
			event.preventDefault();
			closeDropdown(true);
		}
	};

	const openDropdown = (focusSelection = false) => {
		for (const other of doc.querySelectorAll<HTMLElement>('.bpc-custom-dropdown.is-open')) {
			if (other !== picker) {
				other.classList.remove('is-open');
				const otherTrigger = other.querySelector<HTMLButtonElement>('.bpc-custom-dropdown__trigger');
				otherTrigger?.setAttribute('aria-expanded', 'false');
			}
		}
		for (const openMenu of doc.querySelectorAll<HTMLElement>('.bpc-custom-dropdown__menu')) {
			openMenu.remove();
		}

		menu.hidden = false;
		picker.classList.add('is-open');
		trigger.setAttribute('aria-expanded', 'true');
		positionDropdownMenu(menu, trigger, doc);
		floatingCleanup = managePopover(menu, {trigger, width: 270, close: closeDropdown, cleanup: () => undefined});
		doc.addEventListener('pointerdown', onPointerDown, true);
		doc.addEventListener('keydown', onKeyDown);

		if (focusSelection) {
			const activeBtn = optionEntries.find((e) => e.item.value === activeValue)?.button;
			(activeBtn ?? optionEntries[0]?.button)?.focus();
		}
	};

	trigger.addEventListener('click', () => menu.hidden ? openDropdown() : closeDropdown());
	trigger.addEventListener('keydown', (event) => {
		if (event.key !== 'ArrowDown') return;
		event.preventDefault();
		openDropdown(true);
	});

	menu.addEventListener('keydown', (event) => {
		if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Escape'].includes(event.key)) return;
		if (event.key === 'Escape') {
			event.preventDefault();
			closeDropdown(true);
			return;
		}
		const buttons = optionEntries.map((e) => e.button);
		const current = buttons.indexOf(event.target as HTMLButtonElement);
		let next = current;
		if (event.key === 'ArrowDown') next = Math.min(buttons.length - 1, current + 1);
		if (event.key === 'ArrowUp') next = Math.max(0, current - 1);
		if (event.key === 'Home') next = 0;
		if (event.key === 'End') next = buttons.length - 1;
		event.preventDefault();
		buttons[next]?.focus();
	});
}

function commitExplicitChange(store: SettingsStore, onChange?: () => void): void {
	// Discovery writes remain debounced, but a deliberate UI choice must become
	// authoritative before Obsidian can rerender the native Base view.
	onChange?.();
	void store.flush();
}

function positionDropdownMenu(menu: HTMLElement, trigger: HTMLElement, doc: Document): void {
	doc.body.appendChild(menu);
	positionBoundedPopover(menu, {rect: trigger.getBoundingClientRect(), width: 270});
}

function renderStrategySample(sample: HTMLElement, mode: PropertyStrategyMode, singleColor: string): void {
	if (mode === 'smart') {
		const dots = sample.createSpan('bpc-strategy-sample-dots');
		dots.createSpan('bpc-strategy-dot mod-blue');
		dots.createSpan('bpc-strategy-dot mod-green');
		dots.createSpan('bpc-strategy-dot mod-orange');
		dots.createSpan('bpc-strategy-dot mod-purple');
	} else if (mode === 'distinct') {
		const dots = sample.createSpan('bpc-strategy-sample-dots');
		dots.createSpan('bpc-strategy-dot mod-purple');
		dots.createSpan('bpc-strategy-dot mod-teal');
		dots.createSpan('bpc-strategy-dot mod-orange');
		dots.createSpan('bpc-strategy-dot mod-pink');
	} else if (mode === 'single') {
		const dot = sample.createSpan('bpc-strategy-dot mod-single');
		dot.style.setProperty('--bpc-swatch', singleColor);
	} else if (mode === 'neutral') {
		sample.createSpan('bpc-strategy-dot mod-neutral');
	} else if (mode === 'off') {
		sample.createSpan({ cls: 'bpc-strategy-sample-off', text: '—' });
	}
}
