import { Modal, Setting, type App } from 'obsidian';
import { t } from '../../i18n';
import { findDuplicate, type SelectDefinition } from './definitions';
import { OptionsEditor } from './options-editor';
import { addScopeFields, scopeError } from './scope-fields';
import type { SelectionMode } from './selection-mode';
import { TextSuggest } from './suggests';
import { collectValues, propertyNames } from './values';

export interface DefinitionModalOptions {
	definition: SelectDefinition;
	isNew: boolean;
	/** All definitions, to find one for the same property and place. */
	definitions(): readonly SelectDefinition[];
	/** How many values a property takes now; null when it is not a list. */
	modeOf(property: string): SelectionMode | null;
	/** `mode` is null when it was not chosen, or the property is not a list. */
	save(definition: SelectDefinition, mode: SelectionMode | null): void;
}

/** The form for one property's choices. Nothing is changed before it is saved. */
export class DefinitionModal extends Modal {
	private readonly draft: SelectDefinition;
	/** Null until the user chooses. */
	private mode: SelectionMode | null = null;

	constructor(app: App, private readonly options: DefinitionModalOptions) {
		super(app);
		this.draft = { ...options.definition };
		delete this.draft.auto;
	}

	onOpen(): void {
		const { draft, contentEl } = this;
		this.modalEl.classList.add('be-select-modal');
		this.setTitle(this.options.isNew ? t('select.newTitle') : t('select.editTitle', { name: draft.property }));
		const error = createDiv({ cls: 'be-select-error', attr: { role: 'alert' } });
		const changed = () => error.setText('');

		let showMode = () => {};
		let names: string[] | null = null;
		new Setting(contentEl)
			.setName(t('select.property'))
			.setDesc(t('select.propertyDetail'))
			.addText((text) => {
				const set = (value: string) => {
					draft.property = value.trim();
					showMode();
					changed();
				};
				text.setPlaceholder(t('select.propertyPlaceholder')).setValue(draft.property).onChange(set);
				text.inputEl.dataset.beField = 'property';
				new TextSuggest(this.app, text.inputEl, () => names ??= propertyNames(this.app), set);
			});
		addScopeFields(contentEl, this.app, draft, changed);

		const heading = new Setting(contentEl).setName(t('select.options')).setDesc(t('select.optionsDetail'));
		const editor = new OptionsEditor(contentEl.createDiv(), draft.options);
		heading.addButton((button) => button.setButtonText(t('select.collect')).onClick(() => {
			const problem = draft.property ? scopeError(this.app, draft) : t('select.noProperty');
			if (problem) {
				error.setText(problem);
				return;
			}
			const values = collectValues(this.app, draft);
			editor.say(values.length ? t('select.collected', { count: editor.add(values), found: values.length }) : t('select.nothingCollected'));
		}));
		heading.controlEl.append(editor.button);

		const modeSetting = new Setting(contentEl)
			.setName(t('mode.name'))
			.setDesc(t('mode.detail'))
			.addDropdown((dropdown) => {
				dropdown.selectEl.dataset.beField = 'mode';
				dropdown.addOptions({ single: t('mode.single'), multiple: t('mode.multiple') }).onChange((value) => {
					this.mode = value === 'single' ? 'single' : 'multiple';
				});
				showMode = () => {
					const current = this.options.modeOf(draft.property);
					modeSetting.settingEl.toggle(current !== null);
					dropdown.setValue(this.mode ?? current ?? 'multiple');
				};
			});
		showMode();

		const toggle = (name: string, detail: string, key: 'allowOther' | 'allowEmpty' | 'inProperties') => new Setting(contentEl)
			.setName(name)
			.setDesc(detail)
			.addToggle((control) => control.setValue(draft[key]).onChange((value) => {
				draft[key] = value;
				changed();
			}));
		toggle(t('select.allowOther'), t('select.allowOtherDetail'), 'allowOther');
		toggle(t('select.allowEmpty'), t('select.allowEmptyDetail'), 'allowEmpty');
		toggle(t('select.inProperties'), t('select.inPropertiesDetail'), 'inProperties');

		contentEl.append(error);
		const actions = contentEl.createDiv('bpc-confirm-modal__actions');
		actions.createEl('button', { text: t('common.cancel'), attr: { type: 'button' } }).addEventListener('click', () => this.close());
		actions.createEl('button', { text: t('select.save'), cls: 'mod-cta', attr: { type: 'button' } }).addEventListener('click', () => {
			const definition = { ...draft, options: editor.value };
			const problem = this.problemOf(definition);
			if (problem) {
				error.setText(problem);
				return;
			}
			this.options.save(definition, this.options.modeOf(definition.property) && this.mode);
			this.close();
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}

	private problemOf(definition: SelectDefinition): string | null {
		if (!definition.property) return t('select.noProperty');
		const scope = scopeError(this.app, definition);
		if (scope) return scope;
		if (!definition.options.length && !definition.allowOther) return t('select.noOptions');
		return findDuplicate(this.options.definitions(), definition) ? t('select.exists', { name: definition.property }) : null;
	}
}
