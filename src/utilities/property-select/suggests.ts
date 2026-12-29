import { AbstractInputSuggest, type App } from 'obsidian';

const MAX_SHOWN = 100;

/** Suggests texts below a text field of a form. */
export class TextSuggest extends AbstractInputSuggest<string> {
	constructor(app: App, input: HTMLInputElement, private readonly texts: () => readonly string[], choose: (text: string) => void) {
		super(app, input);
		this.limit = MAX_SHOWN;
		this.onSelect((text) => {
			this.setValue(text);
			choose(text);
			this.close();
		});
	}

	protected getSuggestions(query: string): string[] {
		const text = query.trim().toLocaleLowerCase();
		return this.texts().filter((candidate) => candidate.toLocaleLowerCase().includes(text));
	}

	renderSuggestion(text: string, element: HTMLElement): void {
		element.setText(text);
	}
}
