// Lists text in src/ that looks like interface text but does not come from src/i18n.
// Usage: node scripts/find-untranslated.mjs   (exit code 1 when something is found)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import ts from 'typescript';

const SKIP = [/\/i18n\//, /portable-names\.ts$/];
/** Texts that are not interface text: key names, developer-facing errors, stored values. */
const ALLOWED = /^(?:Arrow(?:Up|Down|Left|Right)|Page(?:Up|Down)|Enter|Escape|Home|End|Tab|Delete|Backspace|Mod|Meta|Control|Aa|DIV|SPAN|INPUT|Symbol.*|TypeError|Map|Set|Sort)$/;

function files(dir) {
	return readdirSync(dir).flatMap((name) => {
		const file = path.join(dir, name);
		return statSync(file).isDirectory() ? files(file) : file.endsWith('.ts') ? [file] : [];
	});
}

const found = [];
for (const file of files('src')) {
	if (SKIP.some((pattern) => pattern.test(file))) continue;
	const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
	const visit = (node) => {
		if (ts.isImportDeclaration(node) || ts.isTypeNode(node)) return;
		// Errors thrown for developers are logged, not shown.
		if (ts.isNewExpression(node) && node.expression.getText() === 'InternalError') return;
		let text = null;
		if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) text = node.text;
		else if (ts.isTemplateExpression(node)) text = [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join('{}');
		if (text !== null && !ALLOWED.test(text) && (/^[A-Z][a-z]/.test(text) || /[A-Za-z]{2,} [a-z]{2,}/.test(text)) &&
			!/^[.#:]|bpc-|bases-|mod-|--/.test(text)) {
			const { line } = source.getLineAndCharacterOfPosition(node.getStart());
			found.push(`${file}:${line + 1}: ${text}`);
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
}
for (const entry of found) console.log(entry);
process.exitCode = found.length ? 1 : 0;
