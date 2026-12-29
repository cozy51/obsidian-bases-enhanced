import { Setting, TFolder, type App } from 'obsidian';
import { t } from '../../i18n';
import { normalizeFolder, ROOT_FOLDER, type SelectDefinition } from './definitions';
import { TextSuggest } from './suggests';

export type ScopeDraft = Pick<SelectDefinition, 'folder' | 'subfolders'>;

/** The fields for where a definition is used. They change `draft` and show only what applies. */
export function addScopeFields(container: HTMLElement, app: App, draft: ScopeDraft, changed: () => void): void {
	const folders = app.vault.getAllFolders(true).map(({ path }) => path).sort((left, right) => left.localeCompare(right));
	let folder = draft.folder ?? '';
	new Setting(container)
		.setName(t('select.scope'))
		.setDesc(t('select.scopeDetail'))
		.addDropdown((dropdown) => dropdown
			.addOptions({ vault: t('select.scopeVault'), folder: t('select.scopeFolder') })
			.setValue(draft.folder === null ? 'vault' : 'folder')
			.onChange((value) => {
				draft.folder = value === 'vault' ? null : folder;
				show();
				changed();
			}));
	const folderSetting = new Setting(container)
		.setName(t('select.folder'))
		.setDesc(t('select.folderDetail'))
		.addSearch((search) => {
			const set = (value: string) => {
				folder = value.trim() ? normalizeFolder(value) : '';
				draft.folder = folder;
				changed();
			};
			search.setPlaceholder(t('select.folderPlaceholder')).setValue(folder).onChange(set);
			search.inputEl.dataset.beField = 'folder';
			new TextSuggest(app, search.inputEl, () => folders, set);
		});
	const subfolderSetting = new Setting(container)
		.setName(t('select.subfolders'))
		.setDesc(t('select.subfoldersDetail'))
		.addToggle((toggle) => toggle.setValue(draft.subfolders).onChange((value) => {
			draft.subfolders = value;
			changed();
		}));
	const show = () => {
		folderSetting.settingEl.toggle(draft.folder !== null);
		subfolderSetting.settingEl.toggle(draft.folder !== null);
	};
	show();
}

/** What is wrong with the chosen place, or null. */
export function scopeError(app: App, { folder }: ScopeDraft): string | null {
	if (folder === null) return null;
	if (!folder) return t('select.noFolder');
	return folderExists(app, folder) ? null : t('select.unknownFolder', { folder });
}

export function folderExists(app: App, folder: string): boolean {
	return folder === ROOT_FOLDER || app.vault.getAbstractFileByPath(folder) instanceof TFolder;
}

export function scopeLabel({ folder, subfolders }: ScopeDraft): string {
	if (folder === null) return t('select.scopeVault');
	const name = folder === ROOT_FOLDER ? t('select.rootFolder') : folder;
	return subfolders ? t('select.withSubfolders', { folder: name }) : name;
}
