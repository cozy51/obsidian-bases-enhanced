import type { ColumnLayout } from '../settings/view-settings';
import { ALIGNMENT_CLASSES, alignmentClasses } from './alignment/alignment';
import { TEXT_WRAP_CLASSES, textWrapClasses } from './text-wrap/text-wrap';

const ALL_CLASSES = [...ALIGNMENT_CLASSES, ...TEXT_WRAP_CLASSES];

export interface ColumnLayoutFeatures {
	alignment: boolean;
	textWrap: boolean;
}

/** Puts a column's layout on one of its cells or on its heading, changing only what differs. */
export function applyColumnLayout(
	element: HTMLElement,
	layout: ColumnLayout | undefined,
	header: boolean,
	features: ColumnLayoutFeatures,
): void {
	const wanted = new Set<string>();
	if (layout) {
		if (features.alignment) for (const name of alignmentClasses(layout, header)) wanted.add(name);
		if (features.textWrap && !header) for (const name of textWrapClasses(layout)) wanted.add(name);
	}
	for (const name of ALL_CLASSES) {
		if (element.classList.contains(name) !== wanted.has(name)) element.classList.toggle(name, wanted.has(name));
	}
}

export function clearColumnLayout(element: HTMLElement): void {
	for (const name of ALL_CLASSES) if (element.classList.contains(name)) element.classList.remove(name);
}
