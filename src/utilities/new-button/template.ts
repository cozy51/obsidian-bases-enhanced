import { moment, parseYaml, TFile, type App } from 'obsidian';

export interface TemplateParts { frontmatter: Record<string, unknown> | null; body: string }

/** Fills in `{{title}}`, `{{date}}` and `{{time}}`, with an optional format after a colon. */
export function fillTemplate(content: string, title: string): string {
	const now = moment();
	return content
		// A function, so that a `$` in a title is not read as a replacement pattern.
		.replace(/\{\{title\}\}/gi, () => title)
		.replace(/\{\{date(?::([^}]+))?\}\}/gi, (_match, format?: string) => now.format(format || 'YYYY-MM-DD'))
		.replace(/\{\{time(?::([^}]+))?\}\}/gi, (_match, format?: string) => now.format(format || 'HH:mm'));
}

export function splitTemplate(content: string): TemplateParts {
	const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(content);
	if (!match) return { frontmatter: null, body: content };
	const body = content.slice(match[0].length);
	try {
		const frontmatter: unknown = parseYaml(match[1] ?? '');
		const usable = typeof frontmatter === 'object' && frontmatter !== null && !Array.isArray(frontmatter);
		return { frontmatter: usable ? frontmatter as Record<string, unknown> : null, body };
	} catch {
		return { frontmatter: null, body };
	}
}

/** Adds a template to a new note. Values the note already has, and its text, are kept. */
export async function applyTemplate(app: App, file: TFile, templatePath: string): Promise<void> {
	const template = app.vault.getAbstractFileByPath(templatePath);
	if (!(template instanceof TFile) || template.path === file.path) return;
	const { frontmatter, body } = splitTemplate(fillTemplate(await app.vault.cachedRead(template), file.basename));
	if (frontmatter && Object.keys(frontmatter).length) {
		await app.fileManager.processFrontMatter(file, (properties: Record<string, unknown>) => {
			for (const [key, value] of Object.entries(frontmatter)) {
				// Obsidian adds the view's properties to a new note without a value.
				if (properties[key] === undefined || properties[key] === null) properties[key] = value;
			}
		});
	}
	const text = body.trim();
	if (!text) return;
	await app.vault.process(file, (content) => {
		const separator = !content ? '' : content.endsWith('\n') ? '\n' : '\n\n';
		return `${content}${separator}${text}\n`;
	});
}
