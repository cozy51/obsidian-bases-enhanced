import { t } from '../i18n';
import { App, Modal } from 'obsidian';

export class ResetColumnWidthsConfirmationModal extends Modal {
	constructor(app: App, private readonly onConfirm: () => void) {
		super(app);
	}

	onOpen(): void {
		this.setTitle(t('layout.resetTitle'));
		this.contentEl.createEl('p', {
			text: t('layout.resetBody'),
		});
		const actions = this.contentEl.createDiv('bpc-confirm-modal__actions');
		actions.createEl('button', { text: t('common.cancel'), attr: { type: 'button' } })
			.addEventListener('click', () => this.close());
		const reset = actions.createEl('button', {
			text: t('layout.resetConfirm'),
			cls: 'mod-warning',
			attr: { type: 'button' },
		});
		reset.addEventListener('click', () => {
			this.onConfirm();
			this.close();
		});
		reset.focus();
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
