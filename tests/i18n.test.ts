import { afterEach, describe, expect, it } from 'vitest';
import { currentLanguage, setLanguageOverride, t } from '../src/i18n';
import { en, type TranslationKey } from '../src/i18n/en';
import { ja } from '../src/i18n/ja';

const keys = Object.keys(en) as TranslationKey[];
const placeholders = (text: string) => [...new Set(text.match(/\{\w+\}/g) ?? [])].sort();

afterEach(() => setLanguageOverride(null));

describe('languages', () => {
	it('has every text in both languages, with the same placeholders', () => {
		expect(Object.keys(ja).sort()).toEqual([...keys].sort());
		for (const key of keys) {
			expect(ja[key].trim(), key).not.toBe('');
			expect(placeholders(ja[key]), key).toEqual(placeholders(en[key]));
		}
	});

	it('has no text left in English in the Japanese texts', () => {
		const untranslated = keys.filter((key) => ja[key] === en[key] && /[a-z]{4,} [a-z]{3,}/.test(ja[key]));
		expect(untranslated).toEqual([]);
	});

	it('uses the terms of the specification', () => {
		setLanguageOverride('ja');
		expect(t('toolbar.format')).toBe('書式');
		expect(t('toolbar.layout')).toBe('レイアウト');
		expect(t('wrap.pills')).toBe('複数タグの折り返し');
		expect(t('wrap.pillText')).toBe('タグ内文字列の折り返し');
		expect(t('wrap.text')).toBe('文字列の折り返し');
		expect(t('alignment.horizontal')).toBe('水平位置');
		expect(t('alignment.vertical')).toBe('垂直位置');
		expect(t('pagination.title')).toBe('ページ分割');
		expect(t('pagination.position')).toBe('コントロールの表示位置');
		expect(t('search.placeholder')).toBe('値を検索');
		expect(currentLanguage()).toBe('ja');
		setLanguageOverride('en');
		expect(t('pagination.status', { page: 1, pages: 2, start: 1, end: 5, total: 9 })).toBe('Page 1 of 2 · 1–5 of 9');
	});
});
