import { t } from '../i18n';
import { App, Modal } from 'obsidian';

interface ApplyAllColumnsConfirmationOptions {
	width: number;
	layoutName?: string;
	rowHeightLabel?: string;
	onConfirm: () => void;
}

export class ApplyAllColumnsConfirmationModal extends Modal {
	constructor(app: App, private readonly options: ApplyAllColumnsConfirmationOptions) {
		super(app);
	}

	onOpen(): void {
		const { width, layoutName, rowHeightLabel, onConfirm } = this.options;
		this.setTitle(layoutName ? t('layout.applyNamedTitle', { name: layoutName }) : t('layout.applyTitle'));
		this.contentEl.createEl('p', {
			text: layoutName
				? t('layout.applyNamedBody', { height: rowHeightLabel ?? t('layout.savedRowHeight'), width })
				: t('layout.applyBody', { width }),
		});
		const actions = this.contentEl.createDiv('bpc-confirm-modal__actions');
		actions.createEl('button', { text: t('common.cancel'), attr: { type: 'button' } })
			.addEventListener('click', () => this.close());
		const confirm = actions.createEl('button', {
			text: layoutName ? t('layout.applyLayout') : t('layout.applyAll'),
			cls: 'mod-cta',
			attr: { type: 'button' },
		});
		confirm.addEventListener('click', () => {
			onConfirm();
			this.close();
		});
		confirm.focus();
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
