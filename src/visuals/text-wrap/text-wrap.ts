import type { ColumnLayout } from '../../settings/view-settings';

export const TEXT_WRAP_CLASSES: readonly string[] = ['be-text-nowrap', 'be-text-wrap', 'be-pill-text-wrap'];

/**
 * The classes for how a column shows its text: ordinary text on one line or in full, and,
 * separately, the text inside each pill in full. Wrapping several pills onto more lines is a
 * different setting (`bpc-wrap-pills`), and the two combine.
 */
export function textWrapClasses(layout: ColumnLayout): string[] {
	const classes: string[] = [];
	if (layout.textWrap === 'nowrap') classes.push('be-text-nowrap');
	if (layout.textWrap === 'wrap') classes.push('be-text-wrap');
	if (layout.pillTextWrap) classes.push('be-pill-text-wrap');
	return classes;
}
