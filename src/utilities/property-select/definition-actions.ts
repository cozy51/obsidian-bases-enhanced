import { FuzzySuggestModal, type App, type Menu } from 'obsidian';
import { t } from '../../i18n';
import type { EnhancedSettingsStore } from '../../settings/enhanced-settings';
import { commonFolder, createDefinition, definitionsInUse, ROOT_FOLDER, type SelectDefinition } from './definitions';
import { DefinitionModal } from './definition-modal';
import { RemoveDefinitionModal } from './remove-confirmation';
import { scopeLabel } from './scope-fields';

const NOTE_PREFIX = 'note.';

/** Creates, edits and removes definitions, from the settings and from a column's menu. */
export class DefinitionActions {
	constructor(private readonly app: App, private readonly store: EnhancedSettingsStore) {}

	create(change: Partial<SelectDefinition> = {}, done?: () => void): void {
		this.openForm(createDefinition(change), true, done);
	}

	edit(definition: SelectDefinition, done?: () => void): void {
		this.openForm(definition, false, done);
	}

	remove(definition: SelectDefinition, done?: () => void): void {
		new RemoveDefinitionModal(this.app, definition, () => {
			this.store.removeSelectDefinition(definition.id);
			done?.();
		}).open();
	}

	/** Only what fits the column: setting it up while a note has no choices, changing it when some have. */
	addHeaderItems(menu: Menu, propertyId: string, filePaths: readonly string[]): void {
		if (!this.store.isEnabled('propertySelect') || !propertyId.startsWith(NOTE_PREFIX)) return;
		const property = propertyId.slice(NOTE_PREFIX.length);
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
			save: (saved) => {
				this.store.saveSelectDefinition(saved);
				done?.();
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
