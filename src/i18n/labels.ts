import { currentLanguage, t } from './index';
import { contractLabelsJa } from './contract-labels.ja';

/**
 * Names that come from the shared `bases-contract` package (color names, strategies, operators,
 * reasons a file was not saved) are English there. This gives them in the current language; a text
 * without a translation is returned unchanged.
 */
export function contractLabel(label: string): string {
	if (currentLanguage() !== 'ja') return label;
	return label.split(' · ').map(translatePart).join(' · ');
}

function translatePart(part: string): string {
	const exact = contractLabelsJa[part];
	if (exact) return exact;
	const numbered = /^Color (\d+)$/.exec(part);
	return numbered ? t('color.numbered', { number: numbered[1] ?? '' }) : part;
}

/** `Muted + Bold + Center` in the current language. */
export function joinedContractLabel(label: string): string {
	return label.split(' + ').map(contractLabel).join(' + ');
}
