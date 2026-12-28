import type { ColumnLayout } from '../../settings/view-settings';

const CELL_CLASSES = [
	'be-align-left', 'be-align-center', 'be-align-right',
	'be-valign-top', 'be-valign-middle', 'be-valign-bottom',
];

/** The classes that place a cell's value, or a heading's label, in its box. */
export function alignmentClasses(layout: ColumnLayout, header: boolean): string[] {
	const classes: string[] = [];
	const horizontal = header ? layout.headerAlign : layout.align;
	if (horizontal && horizontal !== 'default') classes.push(`be-align-${horizontal}`);
	if (!header && layout.valign && layout.valign !== 'default') classes.push(`be-valign-${layout.valign}`);
	return classes;
}

export const ALIGNMENT_CLASSES: readonly string[] = CELL_CLASSES;
