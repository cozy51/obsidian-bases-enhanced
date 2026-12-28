import { FuzzySuggestModal, Menu, Notice, TFile, type App, type TAbstractFile } from 'obsidian';
import { t } from '../../i18n';
import type { EnhancedSettingsStore, NewButtonAction } from '../../settings/enhanced-settings';
import { applyTemplate } from './template';

interface Command { id: string; name: string }
interface CommandRegistry {
	listCommands?(): Command[];
	executeCommandById?(id: string): boolean;
}

const TEMPLATE_WAIT_MS = 120_000;
/** Obsidian writes the new note's own properties first. */
const TEMPLATE_DELAY_MS = 200;

/** What a Base's New button does: Obsidian's own action, with a template, or a command instead. */
export class NewButtonActions {
	private pending: { templatePath: string; timer: number } | null = null;
	/** One for each new note that waits for its template. */
	private readonly applyTimers = new Set<number>();

	constructor(private readonly app: App, private readonly store: EnhancedSettingsStore) {}

	dispose(): void {
		this.disarm();
		for (const timer of this.applyTimers) window.clearTimeout(timer);
		this.applyTimers.clear();
	}

	openMenu(event: MouseEvent, key: string): void {
		const current = this.store.settings.newButtonActions[key];
		const menu = new Menu();
		menu.addItem((item) => item
			.setTitle(t('newButton.template'))
			.setIcon('file-text')
			.setChecked(current?.type === 'template')
			.onClick(() => this.chooseTemplate(key)));
		menu.addItem((item) => item
			.setTitle(t('newButton.command'))
			.setIcon('terminal')
			.setChecked(current?.type === 'command')
			.onClick(() => this.chooseCommand(key)));
		menu.addSeparator();
		menu.addItem((item) => item
			.setTitle(t('newButton.native'))
			.setIcon('rotate-ccw')
			.setChecked(!current)
			.onClick(() => this.assign(key, null)));
		menu.showAtMouseEvent(event);
	}

	/** Runs the assigned action. True when Obsidian's own action must not run. */
	run(key: string): boolean {
		const action = this.store.settings.newButtonActions[key];
		if (!action) return false;
		if (action.type === 'template') {
			this.arm(action.templatePath);
			return false;
		}
		if (!this.commands().executeCommandById?.(action.commandId)) {
			new Notice(t('newButton.commandMissing', { name: action.commandName }));
		}
		return true;
	}

	/** The next note that is created gets the template. */
	onCreate(file: TAbstractFile): void {
		const { pending } = this;
		if (!pending || !(file instanceof TFile) || file.extension !== 'md') return;
		this.disarm();
		const timer = window.setTimeout(() => {
			this.applyTimers.delete(timer);
			applyTemplate(this.app, file, pending.templatePath).catch(() => new Notice(t('newButton.templateFailed')));
		}, TEMPLATE_DELAY_MS);
		this.applyTimers.add(timer);
	}

	/** Assignments follow a Base, a note or a template that is renamed. */
	onRename(file: TAbstractFile, oldPath: string): void {
		const { newButtonActions } = this.store.settings;
		let changed = false;
		const next = Object.fromEntries(Object.entries(newButtonActions).map(([key, action]) => {
			const newKey = key.startsWith(`${oldPath}::`) ? `${file.path}${key.slice(oldPath.length)}` : key;
			const newAction = action.type === 'template' && action.templatePath === oldPath
				? { ...action, templatePath: file.path }
				: action;
			if (newKey !== key || newAction !== action) changed = true;
			return [newKey, newAction];
		}));
		if (changed) this.store.update({ newButtonActions: next });
	}

	private assign(key: string, action: NewButtonAction | null): void {
		this.store.setNewButtonAction(key, action);
		new Notice(!action
			? t('newButton.restored')
			: action.type === 'template'
				? t('newButton.usesTemplate', { name: action.templatePath.replace(/^.*\//, '').replace(/\.md$/, '') })
				: t('newButton.runsCommand', { name: action.commandName }));
	}

	private chooseTemplate(key: string): void {
		const files = this.app.vault.getMarkdownFiles().sort((left, right) =>
			left.path.localeCompare(right.path, undefined, { numeric: true, sensitivity: 'base' }));
		if (!files.length) {
			new Notice(t('newButton.noTemplates'));
			return;
		}
		new ChoiceModal(this.app, t('newButton.chooseTemplate'), files, (file) => file.path, (file) =>
			this.assign(key, file ? { type: 'template', templatePath: file.path } : null)).open();
	}

	private chooseCommand(key: string): void {
		const commands = (this.commands().listCommands?.() ?? [])
			.filter((command) => command?.id && command.name)
			.sort((left, right) => left.name.localeCompare(right.name, undefined, { numeric: true, sensitivity: 'base' }));
		if (!commands.length) {
			new Notice(t('newButton.noCommands'));
			return;
		}
		new ChoiceModal(this.app, t('newButton.chooseCommand'), commands, (command) => command.name, (command) =>
			this.assign(key, command ? { type: 'command', commandId: command.id, commandName: command.name } : null)).open();
	}

	private commands(): CommandRegistry {
		return (this.app as App & { commands?: CommandRegistry }).commands ?? {};
	}

	private arm(templatePath: string): void {
		this.disarm();
		if (!(this.app.vault.getAbstractFileByPath(templatePath) instanceof TFile)) {
			new Notice(t('newButton.templateMissing'));
			return;
		}
		this.pending = { templatePath, timer: window.setTimeout(() => this.disarm(), TEMPLATE_WAIT_MS) };
	}

	private disarm(): void {
		if (this.pending) window.clearTimeout(this.pending.timer);
		this.pending = null;
	}
}

/** A search list whose first entry restores Obsidian's own behaviour. */
class ChoiceModal<T> extends FuzzySuggestModal<T | null> {
	constructor(
		app: App,
		placeholder: string,
		private readonly choices: T[],
		private readonly label: (choice: T) => string,
		private readonly choose: (choice: T | null) => void,
	) {
		super(app);
		this.setPlaceholder(placeholder);
	}

	getItems(): Array<T | null> {
		return [null, ...this.choices];
	}

	getItemText(choice: T | null): string {
		return choice === null ? t('newButton.native') : this.label(choice);
	}

	onChooseItem(choice: T | null): void {
		this.choose(choice);
	}
}
