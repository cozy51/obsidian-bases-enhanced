import { Modal, type App } from 'obsidian';
import { t } from '../../i18n';
import type { SelectDefinition } from './definitions';
import { scopeLabel } from './scope-fields';

/** The options are gone after this; the values in the notes stay. */
export class RemoveDefinitionModal extends Modal {
	constructor(app: App, private readonly definition: SelectDefinition, private readonly single: boolean, private readonly remove: () => void) {
		super(app);
	}

	onOpen(): void {
		const { property, options } = this.definition;
		this.setTitle(t('select.removeTitle', { name: property }));
		this.contentEl.createEl('p', { text: t('select.removeBody', { scope: scopeLabel(this.definition), count: options.length }) });
		if (this.single) this.contentEl.createEl('p', { text: t('mode.removeKeeps') });
		const actions = this.contentEl.createDiv('bpc-confirm-modal__actions');
		actions.createEl('button', { text: t('common.cancel'), attr: { type: 'button' } }).addEventListener('click', () => this.close());
		const confirm = actions.createEl('button', { text: t('select.remove'), cls: 'mod-warning', attr: { type: 'button' } });
		confirm.addEventListener('click', () => {
			this.remove();
			this.close();
		});
		confirm.focus();
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
