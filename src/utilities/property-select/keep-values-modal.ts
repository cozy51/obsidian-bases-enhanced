import { Modal, Setting, type App } from 'obsidian';
import { t } from '../../i18n';
import type { SeveralValues } from './selection-mode';

const ROWS_AT_ONCE = 100;

export type KeptValue = SeveralValues & { keep: string };

/** Asks which value each note keeps. A note without an answer is not changed. */
export class KeepValuesModal extends Modal {
	/** By the position in `notes`. */
	private readonly kept = new Map<number, string>();

	constructor(
		app: App,
		private readonly property: string,
		private readonly notes: readonly SeveralValues[],
		private readonly apply: (kept: KeptValue[]) => void,
	) {
		super(app);
	}

	onOpen(): void {
		const { contentEl, kept, notes } = this;
		this.modalEl.classList.add('be-select-modal');
		this.setTitle(t('mode.keepTitle', { name: this.property }));
		contentEl.createEl('p', { text: t('mode.keepBody', { count: notes.length }) });
		const fields = new Map<number, HTMLSelectElement>();
		new Setting(contentEl)
			.setName(t('mode.keepAll'))
			.setDesc(t('mode.keepAllDetail'))
			.addDropdown((dropdown) => {
				dropdown.selectEl.dataset.beField = 'keep-all';
				dropdown
					.addOptions({ later: t('mode.keepLater'), first: t('mode.keepFirst'), last: t('mode.keepLast') })
					.setValue('later')
					.onChange((choice) => {
						kept.clear();
						if (choice !== 'later') notes.forEach(({ values }, index) => kept.set(index, values.at(choice === 'first' ? 0 : -1)!));
						for (const [index, field] of fields) field.value = valueOf(notes[index]!, kept.get(index));
					});
			});

		const list = contentEl.createDiv('be-apply-list');
		const more = contentEl.createEl('button', { attr: { type: 'button' } });
		const showMore = () => {
			for (const [index, note] of [...notes.entries()].slice(fields.size, fields.size + ROWS_AT_ONCE)) {
				const row = list.createEl('label', 'be-apply-item be-keep-item');
				const text = row.createDiv('be-keep-item__note');
				text.createDiv({ text: note.file.basename });
				text.createDiv({ cls: 'be-apply-note', text: note.file.path });
				const field = row.createEl('select', { cls: 'dropdown' });
				field.createEl('option', { text: t('mode.keepLater'), attr: { value: '' } });
				// By position: a value can be any text.
				note.values.forEach((value, position) => {
					if (note.values.indexOf(value) === position) field.createEl('option', { text: value, attr: { value: String(position) } });
				});
				field.value = valueOf(note, kept.get(index));
				field.addEventListener('change', () => {
					if (field.value) kept.set(index, note.values[Number(field.value)]!);
					else kept.delete(index);
				});
				fields.set(index, field);
			}
			if (fields.size < notes.length) more.setText(t('mode.showMore', { count: notes.length - fields.size }));
			else more.remove();
		};
		more.addEventListener('click', showMore);
		showMore();

		const actions = contentEl.createDiv('bpc-confirm-modal__actions');
		actions.createEl('button', { text: t('common.cancel'), attr: { type: 'button' } }).addEventListener('click', () => this.close());
		actions.createEl('button', { text: t('mode.keepApply'), cls: 'mod-cta', attr: { type: 'button' } }).addEventListener('click', () => {
			this.apply([...kept].map(([index, keep]) => ({ ...notes[index]!, keep })));
			this.close();
		});
	}

	onClose(): void {
		this.contentEl.empty();
	}
}

function valueOf({ values }: SeveralValues, keep: string | undefined): string {
	return keep === undefined ? '' : String(values.indexOf(keep));
}
