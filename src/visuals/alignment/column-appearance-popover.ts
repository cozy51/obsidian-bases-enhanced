import { contractLabel } from '../../i18n/labels';
import { t } from '../../i18n';
import { managePopover, positionBoundedPopover } from '../../ui/popover-lifecycle';
import { setIcon, type App } from 'obsidian';
import { normalizeHex, RULE_TEXT_SWATCHES } from '@gabrielbacha/bases-contract';
import { bindRadioGroup } from '../../ui/radio-group';
import {
	DEFAULT_COLUMN_APPEARANCE,
	getNativeColumnAppearance,
	hasNativeColumnAppearance,
	type ColumnTextTone,
	type NativeColumnAppearance,
} from '../../compatibility/native-table-view';
import type { BaseVisualStoreRepository } from '../../settings/base-visual-store';
import { displayPropertyName } from '../colors/color-popover';

export class ColumnAppearancePopover {
	private panel: HTMLElement | null = null;
	private cleanup: (() => void) | null = null;

	constructor(
		private readonly app: App,
		private readonly baseStores?: BaseVisualStoreRepository,
	) {}

	open(
		anchor: HTMLElement,
		scope: HTMLElement,
		propertyId: string,
		onChange: () => void,
	): void {
		this.close();
		const doc = anchor.ownerDocument;
		const panel = doc.body.createDiv('bpc-column-appearance-popover');
		panel.setAttribute('role', 'dialog');
		panel.setAttribute('aria-label', t('column.appearanceFor', { name: displayPropertyName(propertyId) }));
		this.panel = panel;

		const header = panel.createDiv('bpc-column-appearance__header');
		const title = header.createDiv();
		title.createEl('strong', { text: t('column.appearance') });
		title.createSpan({ text: displayPropertyName(propertyId) });
		const close = header.createEl('button', {
			cls: 'clickable-icon',
			attr: { type: 'button', 'aria-label': t('column.closeAppearance') },
		});
		setIcon(close, 'x');
		close.addEventListener('click', () => this.close());

		const baseAppearances = this.baseStores?.getBaseColumnAppearances(scope) ?? {};
		const viewAppearances = this.baseStores?.getViewColumnAppearances?.(scope);
		// New formatting is Base-wide by default. An existing view override keeps
		// its narrower scope until the user explicitly promotes it.
		let applyToAllViews = !hasNativeColumnAppearance(this.app, scope, propertyId, viewAppearances);
		let appearance = getNativeColumnAppearance(this.app, scope, propertyId, baseAppearances, viewAppearances);
		// Both scopes are written through the shared contract's blocks (`basesVisuals` for every view,
		// `basesVisualsView` for one); the older per-view key is only read, never written.
		const commit = (next: NativeColumnAppearance) => {
			appearance = next;
			if (applyToAllViews) {
				this.baseStores?.setViewColumnAppearance?.(scope, propertyId, null);
				this.baseStores?.setBaseColumnAppearance(scope, propertyId, next);
			} else this.baseStores?.setViewColumnAppearance?.(scope, propertyId, next);
			onChange();
		};

		const scopeSection = panel.createDiv('bpc-column-appearance__section');
		const scopeToggle = scopeSection.createEl('label', { cls: 'bpc-column-scope-toggle' });
		const scopeInput = scopeToggle.createEl('input', {
			type: 'checkbox',
			attr: { 'aria-label': t('column.applyAllViewsAria') },
		});
		scopeInput.checked = applyToAllViews;
		const scopeCopy = scopeToggle.createSpan();
		scopeCopy.createEl('strong', { text: t('column.allViewsTitle') });
		scopeCopy.createSpan({ text: t('column.allViewsDetail') });
		scopeInput.addEventListener('change', () => {
			applyToAllViews = scopeInput.checked;
			if (applyToAllViews) {
				this.baseStores?.setViewColumnAppearance?.(scope, propertyId, null);
				this.baseStores?.setBaseColumnAppearance(scope, propertyId, appearance);
			} else {
				this.baseStores?.setBaseColumnAppearance(scope, propertyId, null);
				this.baseStores?.setViewColumnAppearance?.(scope, propertyId, appearance);
			}
			onChange();
		});

		const toneSection = panel.createDiv('bpc-column-appearance__section');
		toneSection.createDiv({ cls: 'bpc-column-appearance__label', text: t('column.textColor') });
		const toneGroup = toneSection.createDiv('bpc-column-tone-options');
		toneGroup.setAttribute('role', 'radiogroup');
		toneGroup.setAttribute('aria-label', t('column.textColorAria'));
		const tones: Array<{ tone: ColumnTextTone; label: string; detail: string }> = [
			{ tone: 'default', label: t('common.default'), detail: t('column.toneNormal') },
			{ tone: 'muted', label: t('common.muted'), detail: t('column.toneMutedDetail') },
			{ tone: 'faint', label: t('column.toneFaint'), detail: t('column.toneFaintDetail') },
			{ tone: 'custom', label: t('common.custom'), detail: t('column.toneCustomDetail') },
		];
		const toneButtons = tones.map(({ tone, label, detail }) => {
			const button = toneGroup.createEl('button', {
				cls: `bpc-column-tone-option mod-${tone}`,
				attr: { type: 'button', role: 'radio' },
			});
			button.setAttribute('aria-checked', String(appearance.tone === tone));
			button.createSpan('bpc-column-tone-option__sample').textContent = 'Aa';
			const copy = button.createSpan('bpc-column-tone-option__copy');
			copy.createEl('strong', { text: label });
			copy.createSpan({ text: detail });
			button.addEventListener('click', () => {
				const align = appearance.align ? { align: appearance.align } : {};
				const next = tone === 'custom'
					? { ...appearance, tone, color: appearance.color ?? '#787774' } as NativeColumnAppearance
					: { tone, bold: appearance.bold, ...align } as NativeColumnAppearance;
				commit(next);
				for (const candidate of toneButtons) {
					candidate.setAttribute('aria-checked', String(candidate === button));
				}
				customRow.hidden = tone !== 'custom';
				if (tone === 'custom') hexInput.focus();
			});
			return button;
		});
		bindRadioGroup(toneGroup, toneButtons);

		const customRow = toneSection.createDiv('bpc-column-custom-color');
		customRow.hidden = appearance.tone !== 'custom';
		const swatches = customRow.createDiv('bpc-column-swatches');
		swatches.setAttribute('role', 'group');
		swatches.setAttribute('aria-label', t('column.textColors'));
		for (const swatch of RULE_TEXT_SWATCHES) {
			const button = swatches.createEl('button', {
				cls: 'bpc-column-swatch',
				attr: { type: 'button', 'aria-label': contractLabel(swatch.name), title: contractLabel(swatch.name) },
			});
			button.style.setProperty('--bpc-swatch', swatch.hex);
			button.addEventListener('click', () => applyCustom(swatch.hex));
		}
		const picker = customRow.createEl('input', {
			type: 'color',
			attr: { 'aria-label': t('column.customTextColor') },
		});
		picker.value = appearance.color ?? '#787774';
		const hexInput = customRow.createEl('input', {
			type: 'text',
			value: appearance.color ?? '#787774',
			attr: {
				'aria-label': t('column.customTextColorHex'),
				maxlength: '7',
				spellcheck: 'false',
			},
		});
		const applyCustom = (value: string) => {
			const color = normalizeHex(value);
			if (!color) {
				hexInput.setAttribute('aria-invalid', 'true');
				return;
			}
			hexInput.removeAttribute('aria-invalid');
			hexInput.value = color;
			picker.value = color;
			commit({ tone: 'custom', bold: appearance.bold, color, ...(appearance.align ? { align: appearance.align } : {}) });
		};
		picker.addEventListener('input', () => applyCustom(picker.value));
		hexInput.addEventListener('change', () => applyCustom(hexInput.value));

		const emphasisSection = panel.createDiv('bpc-column-appearance__section');
		emphasisSection.createDiv({ cls: 'bpc-column-appearance__label', text: t('column.emphasis') });
		const bold = emphasisSection.createEl('button', {
			cls: 'bpc-column-bold-toggle',
			attr: { type: 'button' },
		});
		bold.setAttribute('aria-pressed', String(appearance.bold));
		const boldIcon = bold.createSpan('bpc-column-bold-toggle__icon');
		setIcon(boldIcon, 'bold');
		const boldCopy = bold.createSpan('bpc-column-bold-toggle__copy');
		boldCopy.createEl('strong', { text: t('column.boldColumn') });
		boldCopy.createSpan({ text: t('column.boldDetail') });
		const check = bold.createSpan('bpc-column-bold-toggle__check');
		setIcon(check, 'check');
		bold.addEventListener('click', () => {
			commit({ ...appearance, bold: !appearance.bold });
			bold.setAttribute('aria-pressed', String(appearance.bold));
		});

		const footer = panel.createDiv('bpc-column-appearance__footer');
		const reset = footer.createEl('button', {
			cls: 'clickable-icon',
			attr: { type: 'button' },
		});
		const resetIcon = reset.createSpan();
		setIcon(resetIcon, 'rotate-ccw');
		reset.createSpan({ text: t('column.resetAppearance') });
		reset.addEventListener('click', () => {
			if (applyToAllViews && this.baseStores) {
				this.baseStores.setBaseColumnAppearance(scope, propertyId, null);
				onChange();
			} else commit({ ...DEFAULT_COLUMN_APPEARANCE });
			this.close();
		});

		const dismiss = (event: PointerEvent) => {
			if (!panel.contains(event.target as Node) && !anchor.contains(event.target as Node)) this.close();
		};
		const changeNativeMenuItem = (event: PointerEvent) => {
			const item = (event.target as Element | null)?.closest?.('.menu-item');
			if (item && item !== anchor && !panel.contains(item)) this.close();
		};
		const keydown = (event: KeyboardEvent) => {
			if (event.key !== 'Escape') return;
			event.preventDefault();
			this.close();
			anchor.focus();
		};
		doc.addEventListener('pointerdown', dismiss, true);
		doc.addEventListener('pointerover', changeNativeMenuItem, true);
		panel.addEventListener('keydown', keydown);
		this.cleanup = managePopover(panel, { trigger: anchor, width: 320, beside: true, close: () => this.close(), cleanup: () => {
			doc.removeEventListener('pointerdown', dismiss, true);
			doc.removeEventListener('pointerover', changeNativeMenuItem, true);
			panel.removeEventListener('keydown', keydown);
			anchor.classList.remove('selected');
			panel.remove();
		} });
		positionPopover(panel, anchor);
		queueMicrotask(() => toneButtons.find((button) =>
			button.getAttribute('aria-checked') === 'true')?.focus());
	}

	close(): void {
		this.cleanup?.();
		this.cleanup = null;
		this.panel = null;
	}
}

function positionPopover(panel: HTMLElement, anchor: HTMLElement): void {
	positionBoundedPopover(panel, {rect: anchor.getBoundingClientRect(), width: 320, beside: true});
}
