import {
	cssPixels,
	visibleViewport,
	type CellIndex,
	type CellRect,
	type ColumnInfo,
	type TableData,
	type TableInternals,
	type TableRow,
	type Viewport,
} from '../../compatibility/native-table-internals';
import { HeightMap } from './height-map';

const ROW_HEIGHT_PROPERTY = '--bases-table-row-height';
export const AUTO_CLASS = 'be-row-auto';
/** Each pass measures the rows that came into view, which can bring in more rows. */
const MAX_PASSES = 5;

interface MeasuredHeight {
	height: number;
	/** The generation it was measured in. An older height is an estimate until measured again. */
	generation: number;
}

interface Anchor {
	groupIdx: number;
	row: number;
	path: string;
	/** Distance from the row's top to the top of what can be seen. */
	offset: number;
}

/**
 * Lays out a table whose rows each take the height of their tallest cell.
 *
 * Obsidian's table renders only the rows in view and places them by multiplying the row's index by
 * one row height. This does the same work with a height per row: rows are measured when they come
 * into view and remembered by note, rows never seen are estimated, and when a height above the
 * visible part turns out different the scroll position moves with it, so what is on screen stays.
 */
export class AutoRowLayout {
	private readonly heights = new Map<string, MeasuredHeight>();
	private maps: HeightMap[] = [];
	private generation = 0;
	private estimate: number | null = null;
	private data: TableData | null = null;
	private signature = '';
	private configBlocks: unknown[] = [];
	private anchor: Anchor | null = null;
	private restoreAnchor = false;
	private frame = 0;
	private readonly widthless = new WeakMap<ColumnInfo, TableData>();
	private readonly observed = new Set<HTMLElement>();
	private observer: ResizeObserver | null = null;

	constructor(
		private readonly view: TableInternals,
		private readonly nativeUpdate: () => void,
		/** Applies this plugin's classes to a new row, so that it is measured as it will be shown. */
		private readonly prepareRow: (row: HTMLElement) => void,
		private readonly getWindow: () => Window,
	) {
		view.containerEl.addEventListener('input', this.onEdit, true);
		view.containerEl.addEventListener('focusout', this.onEdit, true);
	}

	/** Measures every row again when it is next in view, and keeps its height until then. */
	invalidate(): void {
		this.generation += 1;
		this.schedule();
	}

	/** Like `invalidate`, after Obsidian itself has redrawn the table with equal rows. */
	recover(): void {
		this.restoreAnchor = true;
		this.invalidate();
	}

	schedule(): void {
		if (this.frame) return;
		this.frame = this.getWindow().requestAnimationFrame(() => {
			this.frame = 0;
			this.view.updateVirtualDisplay();
		});
	}

	dispose(): void {
		if (this.frame) this.getWindow().cancelAnimationFrame(this.frame);
		this.frame = 0;
		this.observer?.disconnect();
		this.observer = null;
		this.observed.clear();
		const { view } = this;
		view.containerEl.removeEventListener('input', this.onEdit, true);
		view.containerEl.removeEventListener('focusout', this.onEdit, true);
		view.containerEl.classList.remove(AUTO_CLASS);
		for (const row of [...view.rows, ...view.unusedRows]) row.el.style.removeProperty(ROW_HEIGHT_PROPERTY);
	}

	update(): void {
		const { view } = this;
		const { data, containerEl, scrollEl } = view;
		if (!data || !containerEl.isShown() || !Array.isArray(data.groupedData) || !Array.isArray(data.properties)) {
			this.nativeUpdate();
			return;
		}
		containerEl.classList.add(AUTO_CLASS);
		if (!this.isReady(data)) this.runNative(data);
		if (!view.rows.length && !view.unusedRows.length) return;

		const { groups } = view;
		const properties = data.properties;
		const doc = containerEl.ownerDocument;
		const focused = doc.activeElement instanceof (doc.defaultView ?? window).HTMLElement &&
			containerEl.contains(doc.activeElement) && doc.activeElement !== containerEl
			? doc.activeElement
			: null;
		this.dropStaleSelection(data);
		containerEl.setChildrenInPlace(groups.map((group) => group.tableEl));
		const collapsed = data.groupedData.map((group) => view.isGroupCollapsed(group));
		groups.forEach((group, index) => group.tableEl.toggleClass('is-collapsed', collapsed[index] ?? false));
		for (const group of groups) {
			const table = group.tableEl.getBoundingClientRect();
			const body = group.tbodyEl.getBoundingClientRect();
			group.selfHeight = table.height - body.height;
			group.childStart = body.top - table.top;
		}

		const base = view.getRowBaseHeight();
		const gap = cssPixels(containerEl, '--bases-table-group-gap', 10);
		const { widths, total: tableWidth } = this.columnWidths(properties);
		this.updateGeneration(data, widths);

		const scrollTop = scrollEl.scrollTop;
		const scrollLeft = scrollEl.scrollLeft;
		const seen = visibleViewport(containerEl);
		const containerWidth = containerEl.getBoundingClientRect().width;
		const viewport = this.extendViewport(seen, base, focused);
		const ltr = getComputedStyle(containerEl).direction !== 'rtl';
		const start = ltr ? viewport.left : containerWidth - viewport.right;
		const end = ltr ? viewport.right : containerWidth - viewport.left;
		containerEl.toggleClass('mod-multiline', false);

		// Where the rows were before this update, so the row at the top can be held in place.
		const keepAnchor = this.restoreAnchor || (view.pendingScroll !== null && view.pendingScroll === view.lastScroll);
		const held = keepAnchor && this.matchesAnchor(this.anchor, data) ? this.anchor : null;
		this.restoreAnchor = false;

		let maps = this.buildMaps(data, collapsed, base);
		let tops = this.groupTops(maps, gap);
		const anchor = held ?? this.anchorAt(seen.top, data, maps, tops);
		const seenTop = seen.top;
		let shift = held ? this.anchorTop(held, maps, tops) + held.offset - seenTop : 0;
		const rendered = new Set<TableRow>();
		let rows: TableRow[] = [];
		let pool = view.rows.slice();
		let unused: TableRow[] = [];
		for (let pass = 1; ; pass += 1) {
			const visible = { ...viewport, top: viewport.top + shift, bottom: viewport.bottom + shift };
			const placed = this.placeRows(data, maps, tops, collapsed, visible, widths, tableWidth, start, end, pool, rendered);
			rows = placed.rows;
			unused = placed.unused;
			const changed = this.measure(placed.fresh, base, widths, start, end);
			if (!changed) break;
			maps = this.buildMaps(data, collapsed, base);
			tops = this.groupTops(maps, gap);
			if (anchor) shift = this.anchorTop(anchor, maps, tops) + anchor.offset - seenTop;
			// Rows keep their measured height from here on; the last pass only moves them.
			if (pass >= MAX_PASSES) {
				this.positionRows(data, maps, collapsed, rows);
				break;
			}
			pool = [...rows, ...unused];
		}
		this.maps = maps;

		this.finishRows(maps, rows, unused, widths);
		const tableHeight = (tops[tops.length - 1] ?? 0);
		groups.forEach((group, index) => {
			group.tableEl.setCssStyles({ top: `${tops[index] ?? 0}px`, width: `${tableWidth}px` });
			group.tbodyEl.setCssStyles({ height: `${maps[index]?.total ?? 0}px` });
			group.tbodyEl.setCssProps({ [ROW_HEIGHT_PROPERTY]: `${base}px` });
			group.virtualize(tableWidth, widths, start, end);
		});
		view.header.virtualize(widths, start, end);
		view.theadEl.setCssStyles({ width: `${tableWidth}px` });
		const children = [view.theadEl, containerEl];
		if (view.footerSummary.shouldDisplay()) {
			children.push(view.footerSummary.el);
			view.footerSummary.el.setCssStyles({ width: `${tableWidth}px` });
			view.footerSummary.virtualize(widths, start, end);
		}
		scrollEl.setChildrenInPlace(children);
		if (focused && focused.isConnected && doc.activeElement !== focused) {
			focused.focus({ preventScroll: true });
			const cell = view.getCellFromDom(focused);
			const index = cell ? view.getCellIndex(cell) : null;
			if (index) view.activeCell = index;
		}
		containerEl.setCssStyles({ width: `${tableWidth}px`, height: `${tableHeight}px` });

		if (view.pendingScroll && !held) {
			scrollEl.scrollTop = tableHeight * view.pendingScroll.top;
			scrollEl.scrollLeft = tableWidth * view.pendingScroll.left;
			view.lastScroll = view.pendingScroll;
			view.pendingScroll = null;
			// The rows for the restored position are drawn by the scroll event this causes.
		} else {
			if (held && view.pendingScroll) scrollEl.scrollLeft = tableWidth * view.pendingScroll.left;
			view.pendingScroll = null;
			if (Math.abs(shift) >= 0.5) scrollEl.scrollTop = scrollTop + shift;
			view.lastScroll = {
				top: tableHeight ? scrollEl.scrollTop / tableHeight : 0,
				left: tableWidth ? scrollLeft / tableWidth : 0,
			};
		}
		this.anchor = this.anchorAt(seenTop + shift, data, maps, tops);
		this.observeRows(rows);
	}

	/** Obsidian's own answer, with the row's position and height corrected. */
	cellRect(native: CellRect, index: CellIndex): CellRect {
		const map = this.maps[index.groupIdx];
		const body = this.view.groups[index.groupIdx]?.tbodyEl;
		if (!map || !body) return native;
		const { scrollEl } = this.view;
		const base = this.view.getRowBaseHeight();
		const bodyTop = body.getBoundingClientRect().top - scrollEl.getBoundingClientRect().top + scrollEl.scrollTop;
		const top = bodyTop + map.top(index.row);
		return {
			...native,
			top: top - base,
			bottom: top + map.height(index.row) + (this.view.footerSummary.shouldDisplay() ? base : 0),
		};
	}

	closestCell(native: CellIndex, event: MouseEvent, groupIdx: number): CellIndex {
		const map = this.maps[groupIdx];
		const body = this.view.groups[groupIdx]?.tbodyEl;
		if (!map?.length || !body) return native;
		const { containerEl } = this.view;
		const scale = containerEl.getBoundingClientRect().width / containerEl.offsetWidth || 1;
		return { ...native, row: map.indexAt((event.clientY - body.getBoundingClientRect().top) / scale) };
	}

	/** An average row in standard rows, for how far Page Up and Page Down move. */
	averageMultiple(): number {
		const base = this.view.getRowBaseHeight();
		return this.estimate && base > 0 ? Math.max(1, this.estimate / base) : 1;
	}

	private readonly onEdit = (event: Event) => {
		const target = event.target as Node | null;
		const row = this.view.rows.find((candidate) => candidate.el.contains(target));
		if (row?.entry) this.markStale(row.entry.file.path);
	};

	private markStale(path: string): void {
		const known = this.heights.get(path);
		if (known) known.generation = -1;
		this.schedule();
	}

	/** Obsidian measures the width of new columns and creates the first rows. */
	private isReady(data: TableData): boolean {
		const { view } = this;
		if (!view.rows.length && !view.unusedRows.length) return false;
		if (view.groups.length !== data.groupedData.length) return false;
		return data.properties.every((property) => {
			const info = view.columnInfo[property];
			if (!info) return false;
			return info.customWidth > 0 || info.contentWidth > 0 || this.widthless.get(info) === data;
		});
	}

	private runNative(data: TableData): void {
		const { view } = this;
		const { containerEl } = view;
		const { pendingScroll, lastScroll } = view;
		// Obsidian sets the height for equal rows; a shorter table would lose the scroll position.
		const minHeight = containerEl.style.minHeight;
		containerEl.style.minHeight = containerEl.style.height;
		view.pendingScroll = null;
		try {
			this.nativeUpdate();
		} finally {
			containerEl.style.minHeight = minHeight;
			if (containerEl.style.height && this.maps.length) {
				const total = this.groupTops(this.maps, cssPixels(containerEl, '--bases-table-group-gap', 10));
				containerEl.style.height = `${total[total.length - 1] ?? 0}px`;
			}
			view.pendingScroll = pendingScroll;
			view.lastScroll = lastScroll;
		}
		for (const property of data.properties) {
			const info = view.columnInfo[property];
			if (info && !info.customWidth && !info.contentWidth) this.widthless.set(info, data);
		}
	}

	private dropStaleSelection(data: TableData): void {
		const { view } = this;
		const lastColumn = data.properties.length - 1;
		const active = view.activeCell;
		if (active) {
			const group = data.groupedData[active.groupIdx];
			if (!group || active.column > lastColumn || active.row > group.entries.length - 1 || view.isGroupCollapsed(group)) {
				view.activeCell = null;
			}
		}
		const selection = view.selection;
		if (selection) {
			const group = data.groupedData[selection.groupIdx];
			if (!group || selection.end > lastColumn || selection.bottom > group.entries.length - 1 || view.isGroupCollapsed(group)) {
				view.selection = null;
			}
		}
	}

	private columnWidths(properties: string[]): { widths: number[]; total: number } {
		const { view } = this;
		const { containerEl } = view;
		for (const cell of view.header.cells) {
			if (!cell.el.isShown()) continue;
			const info = view.columnInfo[cell.prop];
			if (info) info.headerWidth = cell.innerEl.scrollWidth;
		}
		const min = view.minColWidth = cssPixels(containerEl, '--bases-table-column-min-width', 40);
		const max = view.maxColWidth = cssPixels(containerEl, '--bases-table-column-max-width', 300);
		const widths = properties.map((property) => view.columnInfo[property]?.getWidth(min, max) ?? min);
		let total = widths.reduce((sum, width) => sum + width, 0);
		const last = properties[properties.length - 1];
		const available = (containerEl.parentElement?.clientWidth ?? 0) - 1;
		if (last !== undefined && !view.columnInfo[last]?.customWidth && total < available) {
			widths[widths.length - 1] = (widths[widths.length - 1] ?? 0) + available - total;
			total = available;
		}
		return { widths, total };
	}

	/** Heights are measured again after the data, a column's width or the view's settings changed. */
	private updateGeneration(data: TableData, widths: number[]): void {
		const { config } = this.view;
		const blocks = [config.get('basesEnhanced'), config.get('basesStudio')];
		const signature = `${data.properties.join('\n')}|${widths.map((width) => Math.round(width * 2) / 2).join(',')}`;
		if (
			data === this.data && signature === this.signature &&
			blocks.every((block, index) => block === this.configBlocks[index])
		) return;
		this.data = data;
		this.signature = signature;
		this.configBlocks = blocks;
		this.generation += 1;
	}

	private extendViewport(seen: Viewport, base: number, focused: HTMLElement | null): Viewport {
		const { view } = this;
		const previous = view.lastViewport;
		view.lastViewport = { ...seen };
		const viewport = { ...seen };
		const win = this.getWindow();
		if (previous) {
			const x = Math.min(viewport.right - viewport.left, win.innerWidth / 2);
			const y = Math.min(viewport.bottom - viewport.top, win.innerHeight / 2, base * 10);
			if (viewport.left < previous.left) viewport.left -= Math.min(previous.left - viewport.left, x);
			if (viewport.right > previous.right) viewport.right += Math.min(viewport.right - previous.right, x);
			if (viewport.top < previous.top) viewport.top -= Math.min(previous.top - viewport.top, y);
			if (viewport.bottom > previous.bottom) viewport.bottom += Math.min(viewport.bottom - previous.bottom, y);
		}
		// The row and column being edited stay rendered while they are scrolled out of view.
		if (focused) {
			const origin = view.containerEl.getBoundingClientRect();
			const rect = focused.getBoundingClientRect();
			viewport.left = Math.min(viewport.left, rect.left - origin.left);
			viewport.right = Math.max(viewport.right, rect.right - origin.left);
			viewport.top = Math.min(viewport.top, rect.top - origin.top);
			viewport.bottom = Math.max(viewport.bottom, rect.bottom - origin.top);
		}
		return viewport;
	}

	private buildMaps(data: TableData, collapsed: boolean[], base: number): HeightMap[] {
		if (this.estimate === null && this.heights.size) {
			let sum = 0;
			for (const { height } of this.heights.values()) sum += height;
			this.estimate = Math.round(sum / this.heights.size);
		}
		const estimate = Math.max(base, this.estimate ?? base);
		return data.groupedData.map((group, index) => collapsed[index]
			? new HeightMap(0, () => 0)
			: new HeightMap(group.entries.length, (row) => this.heights.get(group.entries[row]?.file.path ?? '')?.height ?? estimate));
	}

	/** Where each group starts, and last the height of the whole table. */
	private groupTops(maps: HeightMap[], gap: number): number[] {
		const tops: number[] = [];
		let top = 0;
		maps.forEach((map, index) => {
			tops.push(top);
			top += (this.view.groups[index]?.selfHeight ?? 0) + map.total;
			if (index < maps.length - 1) top += gap;
		});
		return [...tops, top];
	}

	private anchorAt(position: number, data: TableData, maps: HeightMap[], tops: number[]): Anchor | null {
		if (!Number.isFinite(position) || position <= 0) return null;
		for (let groupIdx = maps.length - 1; groupIdx >= 0; groupIdx -= 1) {
			const map = maps[groupIdx];
			const bodyTop = (tops[groupIdx] ?? 0) + (this.view.groups[groupIdx]?.childStart ?? 0);
			if (!map?.length || position < bodyTop) continue;
			const row = map.indexAt(position - bodyTop);
			const path = data.groupedData[groupIdx]?.entries[row]?.file.path;
			return path === undefined ? null : { groupIdx, row, path, offset: position - bodyTop - map.top(row) };
		}
		return null;
	}

	private anchorTop(anchor: Anchor, maps: HeightMap[], tops: number[]): number {
		return (tops[anchor.groupIdx] ?? 0) + (this.view.groups[anchor.groupIdx]?.childStart ?? 0) +
			(maps[anchor.groupIdx]?.top(anchor.row) ?? 0);
	}

	private matchesAnchor(anchor: Anchor | null, data: TableData): anchor is Anchor {
		return anchor !== null && data.groupedData[anchor.groupIdx]?.entries[anchor.row]?.file.path === anchor.path;
	}

	/** Renders the rows in view, reusing the elements that already show the same note. */
	private placeRows(
		data: TableData,
		maps: HeightMap[],
		tops: number[],
		collapsed: boolean[],
		visible: Viewport,
		widths: number[],
		tableWidth: number,
		start: number,
		end: number,
		pool: TableRow[],
		rendered: Set<TableRow>,
	): { rows: TableRow[]; fresh: TableRow[]; unused: TableRow[] } {
		const { view } = this;
		const rows: TableRow[] = [];
		const fresh: TableRow[] = [];
		const Row = (pool[0] ?? view.unusedRows[0])?.constructor as (new (owner: TableInternals) => TableRow) | undefined;
		if (!Row) return { rows, fresh, unused: pool };
		const wanted: Array<{ groupIdx: number; index: number }> = [];
		maps.forEach((map, groupIdx) => {
			const bodyTop = (tops[groupIdx] ?? 0) + (view.groups[groupIdx]?.childStart ?? 0);
			if (collapsed[groupIdx] || !map.length || bodyTop > visible.bottom || bodyTop + map.total < visible.top) return;
			const last = map.indexAt(visible.bottom - bodyTop);
			for (let index = map.indexAt(visible.top - bodyTop); index <= last; index += 1) wanted.push({ groupIdx, index });
		});
		const children = new Map<number, HTMLElement[]>();
		for (const { groupIdx, index } of wanted) {
			const entry = data.groupedData[groupIdx]?.entries[index];
			const map = maps[groupIdx];
			if (!entry || !map) continue;
			const known = pool.findIndex((row) => row.entry?.file === entry.file);
			const row = (known >= 0 ? pool.splice(known, 1)[0] : view.unusedRows.pop()) ?? new Row(view);
			rows.push(row);
			if (!rendered.has(row) || row.entry !== entry) {
				row.render(entry, data.properties);
				rendered.add(row);
			}
			const measured = this.heights.get(entry.file.path);
			const isFresh = measured?.generation !== this.generation;
			if (isFresh) fresh.push(row);
			// A row is measured with all its columns: one scrolled out of sight may be the tallest.
			row.virtualize(widths, isFresh ? -Infinity : start, isFresh ? Infinity : end);
			row.el.setCssStyles({ top: `${map.top(index)}px`, width: `${tableWidth}px` });
			const elements = children.get(groupIdx) ?? [];
			elements.push(row.el);
			children.set(groupIdx, elements);
		}
		view.groups.forEach((group, groupIdx) => {
			group.tbodyEl.setChildrenInPlace([...(children.get(groupIdx) ?? []), ...this.markers(groupIdx)]);
		});
		view.rows = rows;
		return { rows, fresh, unused: pool };
	}

	/** Measures the rows that need it. True when a height differs from what the layout assumed. */
	private measure(fresh: TableRow[], base: number, widths: number[], start: number, end: number): boolean {
		if (!fresh.length) return false;
		for (const row of fresh) {
			this.prepareRow(row.el);
			row.el.style.setProperty(ROW_HEIGHT_PROPERTY, `${base}px`);
		}
		const measured = fresh.map((row) => row.cells.reduce((height, cell) => Math.max(height, cell.el.offsetHeight), base));
		let changed = false;
		fresh.forEach((row, index) => {
			const height = measured[index] ?? base;
			const path = row.entry?.file.path ?? '';
			const assumed = this.heights.get(path)?.height ?? Math.max(base, this.estimate ?? base);
			if (assumed !== height) changed = true;
			this.heights.set(path, { height, generation: this.generation });
			row.virtualize(widths, start, end);
		});
		return changed;
	}

	private positionRows(data: TableData, maps: HeightMap[], collapsed: boolean[], rows: TableRow[]): void {
		const shown = new Set(rows);
		data.groupedData.forEach((group, groupIdx) => {
			if (collapsed[groupIdx]) return;
			for (const row of shown) {
				if (row.el.parentElement !== this.view.groups[groupIdx]?.tbodyEl) continue;
				const index = group.entries.findIndex((entry) => entry === row.entry);
				if (index >= 0) row.el.setCssStyles({ top: `${maps[groupIdx]?.top(index) ?? 0}px` });
			}
		});
	}

	private markers(groupIdx: number): HTMLElement[] {
		const { view } = this;
		const elements: HTMLElement[] = [];
		if (view.activeCell?.groupIdx === groupIdx) elements.push(view.activeCellEl);
		if (view.selection?.groupIdx === groupIdx) elements.push(view.selectionEl);
		return elements;
	}

	private finishRows(maps: HeightMap[], rows: TableRow[], unused: TableRow[], widths: number[]): void {
		const { view } = this;
		for (const row of rows) {
			const height = this.heights.get(row.entry?.file.path ?? '')?.height ?? view.getRowBaseHeight();
			row.el.style.setProperty(ROW_HEIGHT_PROPERTY, `${height}px`);
		}
		for (const row of unused) row.el.detach();
		view.unusedRows = [...unused, ...view.unusedRows].slice(0, 10);

		const left = (column: number) => widths.slice(0, column).reduce((sum, width) => sum + width, 0);
		const active = view.activeCell;
		const activeMap = active ? maps[active.groupIdx] : undefined;
		if (active && activeMap) {
			const x = active.column === 0 ? 1 : 0;
			const y = active.row === 0 ? 1 : 0;
			view.activeCellEl.toggleClass('mod-selection', Boolean(view.selection));
			view.activeCellEl.setCssStyles({
				insetBlockStart: `${activeMap.top(active.row) + y}px`,
				insetInlineStart: `${left(active.column) + x}px`,
				width: `${(widths[active.column] ?? 0) - 1 - x}px`,
				height: `${activeMap.height(active.row) - 1 - y}px`,
			});
		}
		const selection = view.selection;
		const selectionMap = selection ? maps[selection.groupIdx] : undefined;
		if (selection && selectionMap) {
			view.selectionEl.setCssStyles({
				insetBlockStart: `${selectionMap.top(selection.top)}px`,
				insetInlineStart: `${left(selection.start)}px`,
				width: `${left(selection.end + 1) - left(selection.start)}px`,
				height: `${selectionMap.top(selection.bottom + 1) - selectionMap.top(selection.top)}px`,
			});
		}
	}

	/** Content that grows after it was measured (an image, a cell being edited) grows its row. */
	private observeRows(rows: TableRow[]): void {
		const Observer = (this.getWindow() as Window & { ResizeObserver?: typeof ResizeObserver }).ResizeObserver;
		if (!Observer) return;
		this.observer ??= new Observer((records) => {
			for (const { target } of records) {
				const element = target as HTMLElement;
				const row = this.view.rows.find((candidate) => candidate.el === element.parentElement);
				const path = row?.entry?.file.path;
				const known = path === undefined ? undefined : this.heights.get(path);
				if (path !== undefined && known && element.offsetHeight > known.height) this.markStale(path);
			}
		});
		const cells = new Set(rows.flatMap((row) => row.cells.map((cell) => cell.el)).filter((element) => element.isConnected));
		for (const element of this.observed) {
			if (cells.has(element)) continue;
			this.observer.unobserve(element);
			this.observed.delete(element);
		}
		for (const element of cells) {
			if (this.observed.has(element)) continue;
			this.observed.add(element);
			this.observer.observe(element);
		}
	}
}
