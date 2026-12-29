import { FuzzySuggestModal, Notice, type App, type Menu } from 'obsidian';
import { t } from '../../i18n';
import { writeBackup } from '../../migration/backup';
import type { EnhancedSettingsStore } from '../../settings/enhanced-settings';
import { commonFolder, createDefinition, definitionsInUse, ROOT_FOLDER, sameProperty, type SelectDefinition } from './definitions';
import { DefinitionModal } from './definition-modal';
import { KeepValuesModal, type KeptValue } from './keep-values-modal';
import { RemoveDefinitionModal } from './remove-confirmation';
import { scopeLabel } from './scope-fields';
import { findSeveralValues, hasSelectionMode, keepValue, selectionModeOf, withSelectionMode, type SelectionMode } from './selection-mode';
import { collectValues } from './values';

const NOTE_PREFIX = 'note.';

/** Creates, edits and removes definitions, and sets how many values a property takes, from the settings and from a column's menu. */
export class DefinitionActions {
	constructor(private readonly app: App, private readonly store: EnhancedSettingsStore, private readonly pluginFolder: string) {}

	create(change: Partial<SelectDefinition> = {}, done?: () => void): void {
		this.openForm(createDefinition(change), true, done);
	}

	edit(definition: SelectDefinition, done?: () => void): void {
		this.openForm(definition, false, done);
	}

	remove(definition: SelectDefinition, done?: () => void): void {
		new RemoveDefinitionModal(this.app, definition, this.modeOf(definition.property) === 'single', () => {
			this.store.removeSelectDefinition(definition.id);
			done?.();
		}).open();
	}

	modeOf(property: string): SelectionMode {
		return selectionModeOf(this.store.settings.selectionModes, property);
	}

	/** Before a property takes one value only, the user decides about the notes that have several. */
	setMode(property: string, mode: SelectionMode, done?: () => void): void {
		if (mode === this.modeOf(property)) return;
		const notes = mode === 'single' ? findSeveralValues(this.app, property) : [];
		if (notes.length) {
			new KeepValuesModal(this.app, property, notes, (kept) => {
				void this.changeToSingle(property, kept, notes.length).then(done);
			}).open();
			return;
		}
		this.saveMode(property, mode);
		new Notice(t(mode === 'single' ? 'mode.nowSingle' : 'mode.nowMultiple', { name: property }));
		done?.();
	}

	/** Only what fits the column: setting it up while a note has no choices, changing it when some have. */
	addHeaderItems(menu: Menu, propertyId: string, filePaths: readonly string[], isList = false): void {
		if (!this.store.isEnabled('propertySelect') || !propertyId.startsWith(NOTE_PREFIX)) return;
		const property = propertyId.slice(NOTE_PREFIX.length);
		if (isList || hasSelectionMode(this.app, this.store.settings.selectionModes, property)) this.addModeItems(menu, property);
		const { used, uncovered } = definitionsInUse(this.store.settings.selectProperties, property, filePaths);
		if (uncovered) {
			menu.addItem((item) => item
				.setTitle(t('select.menuSet'))
				.setIcon('list-checks')
				.setSection('view')
				.onClick(() => {
					const folder = commonFolder(filePaths);
					this.create({ property, folder: folder === ROOT_FOLDER ? null : folder });
				}));
		}
		if (!used.length) return;
		menu.addItem((item) => item
			.setTitle(t('select.menuEdit'))
			.setIcon('list-checks')
			.setSection('view')
			.onClick(() => this.choose(used, (definition) => this.edit(definition))));
		menu.addItem((item) => item
			.setTitle(t('select.menuRemove'))
			.setIcon('list-x')
			.setSection('view')
			.onClick(() => this.choose(used, (definition) => this.remove(definition))));
	}

	private addModeItems(menu: Menu, property: string): void {
		const current = this.modeOf(property);
		for (const mode of ['single', 'multiple'] as const) {
			menu.addItem((item) => item
				.setTitle(t(mode === 'single' ? 'mode.menuSingle' : 'mode.menuMultiple'))
				.setIcon(mode === 'single' ? 'circle-dot' : 'list')
				.setSection('view')
				.setChecked(mode === current)
				.onClick(() => this.setMode(property, mode)));
		}
	}

	private saveMode(property: string, mode: SelectionMode): void {
		const { selectionModes, selectProperties } = this.store.settings;
		const ofProperty = selectProperties.filter((definition) => sameProperty(definition.property, property));
		let definitions = selectProperties;
		if (mode === 'multiple') definitions = selectProperties.filter((definition) => !(definition.auto && ofProperty.includes(definition)));
		else if (!ofProperty.length) {
			const definition = createDefinition({ property, allowOther: true, auto: true });
			definitions = [...selectProperties, { ...definition, options: collectValues(this.app, definition) }];
		}
		this.store.update({ selectionModes: withSelectionMode(selectionModes, property, mode), selectProperties: definitions });
	}

	/** The values that go are in a backup first. Without one, nothing is changed. */
	private async changeToSingle(property: string, kept: readonly KeptValue[], total: number): Promise<void> {
		let changed = 0;
		if (kept.length) {
			const values = Object.fromEntries(kept.map(({ file, values }) => [file.path, values]));
			try {
				await writeBackup(this.app.vault.adapter, this.pluginFolder, new Date(), [
					['property-values.json', JSON.stringify({ property, values }, null, 2)],
				]);
			} catch (error) {
				console.error('Bases Enhanced: no backup of the values, so nothing was changed.', error);
				new Notice(t('mode.noBackup'));
				return;
			}
		}
		// Before the notes lose values, which stay as choices.
		this.saveMode(property, 'single');
		for (const note of kept) {
			try {
				if (await keepValue(this.app, note, property, note.keep)) changed += 1;
			} catch (error) {
				console.error('Bases Enhanced: the property was not saved.', error);
			}
		}
		const lines = [t('mode.nowSingle', { name: property })];
		if (changed) lines.push(t('mode.changed', { count: changed }));
		if (changed < total) lines.push(t('mode.unchanged', { count: total - changed }));
		new Notice(lines.join('\n'), 10000);
	}

	/** A table can show notes of several folders, each with its own choices. */
	private choose(definitions: SelectDefinition[], act: (definition: SelectDefinition) => void): void {
		const [only] = definitions;
		if (definitions.length === 1 && only) act(only);
		else new ChooseDefinitionModal(this.app, definitions, act).open();
	}

	private openForm(definition: SelectDefinition, isNew: boolean, done?: () => void): void {
		new DefinitionModal(this.app, {
			definition,
			isNew,
			definitions: () => this.store.settings.selectProperties,
			modeOf: (property) => hasSelectionMode(this.app, this.store.settings.selectionModes, property) ? this.modeOf(property) : null,
			save: (saved, mode) => {
				this.store.saveSelectDefinition(saved);
				done?.();
				if (mode) this.setMode(saved.property, mode, done);
			},
		}).open();
	}
}

class ChooseDefinitionModal extends FuzzySuggestModal<SelectDefinition> {
	constructor(app: App, private readonly definitions: SelectDefinition[], private readonly act: (definition: SelectDefinition) => void) {
		super(app);
		this.setPlaceholder(t('select.chooseScope'));
	}

	getItems(): SelectDefinition[] {
		return this.definitions;
	}

	getItemText(definition: SelectDefinition): string {
		return `${scopeLabel(definition)} — ${definition.options.join(', ')}`;
	}

	onChooseItem(definition: SelectDefinition): void {
		this.act(definition);
	}
}
