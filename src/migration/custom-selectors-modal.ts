import { Modal, Setting, type App } from 'obsidian';
import { t } from '../i18n';
import { addScopeFields, scopeError } from '../utilities/property-select/scope-fields';
import type { FoundSelector, SelectorScope } from './custom-selectors';

/** Lets the user choose the properties to take over from Custom Selectors, and where they are used. */
export class CustomSelectorsModal extends Modal {
	constructor(
		app: App,
		private readonly selectors: FoundSelector[],
		private readonly apply: (names: string[], scope: SelectorScope) => void,
	) {
		super(app);
	}

	onOpen(): void {
		this.modalEl.classList.add('be-select-modal');
		this.setTitle(t('selectors.title'));
		this.contentEl.createEl('p', { text: t('selectors.body') });
		const chosen = new Set(this.selectors.map(({ name }) => name));
		const scope: SelectorScope = { folder: null, subfolders: true, inProperties: true };
		const error = createDiv({ cls: 'be-select-error', attr: { role: 'alert' } });
		const list = this.contentEl.createDiv('be-apply-list');
		for (const { name, options, defaultFirst } of this.selectors) {
			const label = list.createEl('label', 'be-apply-item');
			const box = label.createEl('input', { attr: { type: 'checkbox' } });
			box.checked = true;
			box.addEventListener('change', () => {
				if (box.checked) chosen.add(name);
				else chosen.delete(name);
				confirm.disabled = !chosen.size;
			});
			const text = label.createDiv();
			text.createDiv({ text: name });
			text.createDiv({ cls: 'be-apply-note', text: options.join(', ') });
			if (defaultFirst) text.createDiv({ cls: 'be-apply-note', text: t('selectors.noDefault') });
		}
		addScopeFields(this.contentEl, this.app, scope, () => error.setText(''));
		new Setting(this.contentEl)
			.setName(t('select.inProperties'))
			.setDesc(t('select.inPropertiesDetail'))
			.addToggle((toggle) => toggle.setValue(scope.inProperties).onChange((value) => { scope.inProperties = value; }));
		this.contentEl.append(error);
		const actions = this.contentEl.createDiv('bpc-confirm-modal__actions');
		actions.createEl('button', { text: t('common.cancel'), attr: { type: 'button' } }).addEventListener('click', () => this.close());
		const confirm = actions.createEl('button', { text: t('migration.start'), cls: 'mod-cta', attr: { type: 'button' } });
		confirm.addEventListener('click', () => {
			const problem = scopeError(this.app, scope);
			if (problem) {
				error.setText(problem);
				return;
			}
			this.apply([...chosen], scope);
			this.close();
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}
