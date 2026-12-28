import { Modal, type App, type TFile } from 'obsidian';
import { t } from '../i18n';
import type { ApplyPlan, BasePlan } from './apply-to-bases';

/** Shows what each Base would get, and lets the user choose the Bases. */
export class ApplyToBasesModal extends Modal {
	constructor(app: App, private readonly plan: ApplyPlan, private readonly apply: (files: TFile[]) => void) {
		super(app);
	}

	onOpen(): void {
		this.setTitle(t('apply.title'));
		this.contentEl.createEl('p', { text: t('apply.body') });
		const chosen = new Set(this.plan.bases);
		const boxes: HTMLInputElement[] = [];
		const all = this.checkbox(this.contentEl, t('apply.all'));
		const list = this.contentEl.createDiv('be-apply-list');
		const actions = this.contentEl.createDiv('bpc-confirm-modal__actions');
		const cancel = actions.createEl('button', { text: t('common.cancel'), attr: { type: 'button' } });
		cancel.addEventListener('click', () => this.close());
		const confirm = actions.createEl('button', { cls: 'mod-cta', attr: { type: 'button' } });
		const update = () => {
			all.checked = chosen.size === this.plan.bases.length;
			all.indeterminate = chosen.size > 0 && !all.checked;
			confirm.disabled = !chosen.size;
			confirm.setText(t('apply.confirm', { count: chosen.size }));
		};
		for (const base of this.plan.bases) {
			const box = this.checkbox(list, base.file.path, describe(base));
			boxes.push(box);
			box.addEventListener('change', () => {
				if (box.checked) chosen.add(base);
				else chosen.delete(base);
				update();
			});
		}
		all.addEventListener('change', () => {
			chosen.clear();
			if (all.checked) for (const base of this.plan.bases) chosen.add(base);
			for (const box of boxes) box.checked = all.checked;
			update();
		});
		if (this.plan.unusable.length) {
			this.contentEl.insertBefore(
				createEl('p', { cls: 'be-apply-note', text: t('apply.unusable', { paths: this.plan.unusable.join(', ') }) }),
				actions,
			);
		}
		confirm.addEventListener('click', () => {
			this.apply([...chosen].map((base) => base.file));
			this.close();
		});
		update();
		confirm.focus();
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private checkbox(parent: HTMLElement, name: string, detail = ''): HTMLInputElement {
		const label = parent.createEl('label', 'be-apply-item');
		const box = label.createEl('input', { attr: { type: 'checkbox' } });
		box.checked = true;
		const text = label.createDiv();
		text.createDiv({ text: name });
		if (detail) text.createDiv({ cls: 'be-apply-note', text: detail });
		return box;
	}
}

function describe(base: BasePlan): string {
	return [
		base.colors ? t('apply.colors', { count: base.colors }) : '',
		base.styles ? t('apply.styles', { count: base.styles }) : '',
		base.rules ? t('apply.rules', { count: base.rules }) : '',
		base.leftOut ? t('apply.leftOut', { count: base.leftOut }) : '',
	].filter(Boolean).join(' · ');
}
