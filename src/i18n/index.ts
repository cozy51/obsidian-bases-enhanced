import { getLanguage } from 'obsidian';
import { en, type TranslationKey } from './en';
import { ja } from './ja';

export type { TranslationKey };
export type TranslationParams = Record<string, string | number>;

/** The plugin follows Obsidian's own language: Japanese when Obsidian is Japanese, English otherwise. */
export type PluginLanguage = 'ja' | 'en';

let override: PluginLanguage | null = null;

export function currentLanguage(): PluginLanguage {
	if (override) return override;
	return obsidianLanguage().toLowerCase().startsWith('ja') ? 'ja' : 'en';
}

/** Fixes the language, for tests. `null` follows Obsidian again. */
export function setLanguageOverride(language: PluginLanguage | null): void {
	override = language;
}

/** The text for a key in the current language, with its `{name}` placeholders filled in. */
export function t(key: TranslationKey, params?: TranslationParams): string {
	const text = (currentLanguage() === 'ja' ? ja : en)[key];
	if (!params) return text;
	return text.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
		name in params ? String(params[name]) : placeholder);
}

function obsidianLanguage(): string {
	try {
		return getLanguage();
	} catch {
		return 'en';
	}
}
