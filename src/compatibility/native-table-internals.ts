import type { NativeViewConfig } from './native-table-view';

/**
 * The internals of Obsidian's table view that the row height works with. They are not public, so
 * `supportsRowLayout` checks all of them and the table keeps its standard layout when one is
 * missing or has changed.
 */
export interface TableInternals {
	app?: unknown;
	containerEl: HTMLElement;
	scrollEl: HTMLElement;
	theadEl: HTMLElement;
	config: NativeViewConfig;
	data: TableData | null;
	groups: TableGroup[];
	header: { cells: HeaderCell[]; virtualize(widths: number[], start: number, end: number): void };
	footerSummary: {
		el: HTMLElement;
		shouldDisplay(): boolean;
		virtualize(widths: number[], start: number, end: number): void;
	};
	rows: TableRow[];
	unusedRows: TableRow[];
	columnInfo: Record<string, ColumnInfo | undefined>;
	activeCell: CellIndex | null;
	activeCellEl: HTMLElement;
	selection: CellSelection | null;
	selectionEl: HTMLElement;
	lastViewport: Viewport | null;
	lastScroll: ScrollRatio | null;
	pendingScroll: ScrollRatio | null;
	minColWidth: number;
	maxColWidth: number;
	isGroupCollapsed(group: TableDataGroup): boolean;
	getCellFromDom(element: Element): unknown;
	getCellIndex(cell: unknown): CellIndex | null;
	getRowBaseHeight(): number;
	getRowHeightMult(): number;
	getCellRect(index: CellIndex): CellRect;
	getClosestCellIndexWithinGroup(event: MouseEvent, groupIdx: number): CellIndex;
	updateVirtualDisplay(): void;
}

export interface TableEntry { file: { path: string } }
export interface TableDataGroup { entries: TableEntry[] }
export interface TableData { properties: string[]; groupedData: TableDataGroup[] }
export interface TableGroup {
	tableEl: HTMLElement;
	tbodyEl: HTMLElement;
	selfHeight: number;
	childStart: number;
	virtualize(width: number, widths: number[], start: number, end: number): void;
}
export interface HeaderCell { prop: string; el: HTMLElement; innerEl: HTMLElement }
export interface TableRow {
	el: HTMLElement;
	entry?: TableEntry;
	cells: Array<{ el: HTMLElement; prop: string }>;
	render(entry: TableEntry, properties: string[]): void;
	virtualize(widths: number[], start: number, end: number): void;
}
export interface ColumnInfo {
	headerWidth: number;
	contentWidth: number;
	customWidth: number;
	getWidth(min: number, max: number): number;
}
export interface CellIndex { groupIdx: number; row: number; column: number }
export interface CellSelection { groupIdx: number; top: number; bottom: number; start: number; end: number }
export interface CellRect { top: number; bottom: number; left: number; right: number }
export interface Viewport { top: number; bottom: number; left: number; right: number }
export interface ScrollRatio { top: number; left: number }

const METHODS = [
	'isGroupCollapsed', 'getCellFromDom', 'getCellIndex', 'getRowBaseHeight', 'getRowHeightMult',
	'getCellRect', 'getClosestCellIndexWithinGroup', 'updateVirtualDisplay',
] as const;
const ELEMENTS = ['containerEl', 'scrollEl', 'theadEl', 'activeCellEl', 'selectionEl'] as const;
const LISTS = ['groups', 'rows', 'unusedRows'] as const;

/** Fixed heights need only the height functions. */
export function supportsFixedHeight(view: unknown): view is TableInternals {
	const candidate = view as Partial<TableInternals> | null;
	return typeof candidate?.getRowBaseHeight === 'function' && typeof candidate.getRowHeightMult === 'function' &&
		typeof candidate.updateVirtualDisplay === 'function';
}

export function supportsRowLayout(view: unknown): view is TableInternals {
	if (typeof view !== 'object' || view === null) return false;
	const candidate = view as Record<string, unknown>;
	return METHODS.every((name) => typeof candidate[name] === 'function') &&
		ELEMENTS.every((name) => (candidate[name] as { nodeType?: unknown } | undefined)?.nodeType === 1) &&
		LISTS.every((name) => Array.isArray(candidate[name])) &&
		typeof candidate.columnInfo === 'object' && candidate.columnInfo !== null &&
		typeof (candidate.header as { virtualize?: unknown } | undefined)?.virtualize === 'function' &&
		typeof (candidate.footerSummary as { shouldDisplay?: unknown } | undefined)?.shouldDisplay === 'function';
}

/**
 * The part of an element that can be seen inside its scrolling ancestors, in the element's own
 * coordinates. It answers as Obsidian's table does for itself, without limit in a print or export.
 */
export function visibleViewport(element: HTMLElement): Viewport {
	if (element.closest('.print')) return { top: 0, left: 0, bottom: Infinity, right: Infinity };
	const rect = element.getBoundingClientRect();
	const scale = rect.width > 0
		? element.clientWidth / Math.round(rect.width)
		: rect.height > 0 ? element.clientHeight / Math.round(rect.height) : 1;
	const doc = element.ownerDocument;
	const win = doc.defaultView ?? window;
	let left = 0;
	let right = win.innerWidth;
	let top = 0;
	let bottom = win.innerHeight;
	let node: Node | null = element.parentNode;
	while (node && node !== doc.body) {
		if (node.nodeType === 11) {
			node = (node as ShadowRoot).host ?? null;
			continue;
		}
		if (node.nodeType !== 1) break;
		const parent = node as HTMLElement;
		const style = win.getComputedStyle(parent);
		if (
			(parent.scrollHeight > parent.clientHeight || parent.scrollWidth > parent.clientWidth) &&
			style.overflow !== 'visible'
		) {
			const bounds = parent.getBoundingClientRect();
			left = Math.max(left, bounds.left);
			right = Math.min(right, bounds.right);
			top = Math.max(top, bounds.top);
			bottom = Math.min(parent === element.parentNode ? win.innerHeight : bottom, bounds.bottom);
		}
		node = style.position === 'absolute' || style.position === 'fixed' ? parent.offsetParent : parent.parentNode;
	}
	return {
		left: scale * (left - rect.left),
		right: scale * (Math.max(left, right) - rect.left),
		top: scale * (top - rect.top),
		bottom: scale * (Math.max(top, bottom) - rect.top),
	};
}

export function cssPixels(element: HTMLElement, property: string, fallback: number): number {
	const value = Number.parseFloat((element.ownerDocument.defaultView ?? window)
		.getComputedStyle(element).getPropertyValue(property));
	return Number.isFinite(value) ? value : fallback;
}
