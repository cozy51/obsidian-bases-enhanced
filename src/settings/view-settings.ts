import type { NativeViewConfig } from '../compatibility/native-table-view';
import { isControlPosition, isRecord, type ControlPosition } from './enhanced-settings';

/**
 * The settings Bases Enhanced adds to a view. They are saved in the view itself, under one key, so
 * they belong to that view of that Base and travel with the file:
 *
 *     views:
 *       - type: table
 *         basesEnhanced:
 *           version: 1
 *           rowHeight: { mode: auto }
 *           columns:
 *             note.sev: { align: center, valign: middle }
 *
 * Only what differs from the standard is saved. Fields this version does not know are kept.
 */
export const VIEW_KEY = 'basesEnhanced';
export const VIEW_VERSION = 1;

export const HORIZONTAL_ALIGNMENTS = ['default', 'left', 'center', 'right'] as const;
export type HorizontalAlignment = typeof HORIZONTAL_ALIGNMENTS[number];
export const VERTICAL_ALIGNMENTS = ['default', 'top', 'middle', 'bottom'] as const;
export type VerticalAlignment = typeof VERTICAL_ALIGNMENTS[number];
export const TEXT_WRAP_MODES = ['default', 'nowrap', 'wrap'] as const;
export type TextWrapMode = typeof TEXT_WRAP_MODES[number];
export const ROW_HEIGHT_MODES = ['default', 'fixed', 'auto'] as const;
export type RowHeightMode = typeof ROW_HEIGHT_MODES[number];

export const MIN_ROW_HEIGHT = 20;
export const MAX_ROW_HEIGHT = 600;
export const DEFAULT_FIXED_ROW_HEIGHT = 60;

export interface ColumnLayout {
	/** Horizontal position of the cells. 'default' overrides an alignment saved by Bases Visuals. */
	align?: HorizontalAlignment;
	/** Vertical position of the cells. */
	valign?: VerticalAlignment;
	/** Horizontal position of the column heading, independent of the cells. */
	headerAlign?: HorizontalAlignment;
	/** How ordinary text is shown. */
	textWrap?: TextWrapMode;
	/** Break the text inside each pill instead of cutting it off. */
	pillTextWrap?: boolean;
}
export type ColumnLayoutKey = keyof ColumnLayout;

export interface RowHeightSettings {
	mode: RowHeightMode;
	/** The height in pixels for the 'fixed' mode. */
	px: number;
}

export interface PaginationSettings {
	enabled: boolean;
	/** Where the controls of this view are; null follows the plugin setting. */
	position: ControlPosition | null;
}

export interface EnhancedViewSettings {
	rowHeight: RowHeightSettings;
	pagination: PaginationSettings;
	columns: Readonly<Record<string, ColumnLayout>>;
}

const EMPTY: EnhancedViewSettings = {
	rowHeight: { mode: 'default', px: DEFAULT_FIXED_ROW_HEIGHT },
	pagination: { enabled: true, position: null },
	columns: {},
};

/** Parsed blocks by the object they were read from: a table reads its settings for every cell. */
const PARSED = new WeakMap<object, EnhancedViewSettings>();

export function readViewSettings(config: Pick<NativeViewConfig, 'get'> | null | undefined): EnhancedViewSettings {
	const raw = config?.get(VIEW_KEY);
	if (!isRecord(raw)) return EMPTY;
	let parsed = PARSED.get(raw);
	if (!parsed) PARSED.set(raw, parsed = parse(raw));
	return parsed;
}

/** True when the block was saved by a newer version; it is read as far as possible, never written. */
export function isNewerViewBlock(config: Pick<NativeViewConfig, 'get'> | null | undefined): boolean {
	const raw = config?.get(VIEW_KEY);
	return isRecord(raw) && typeof raw.version === 'number' && raw.version > VIEW_VERSION;
}

function parse(raw: Record<string, unknown>): EnhancedViewSettings {
	const rowHeight = isRecord(raw.rowHeight) ? raw.rowHeight : {};
	const pagination = isRecord(raw.pagination) ? raw.pagination : {};
	const columns: Record<string, ColumnLayout> = {};
	if (isRecord(raw.columns)) {
		for (const [propertyId, value] of Object.entries(raw.columns)) {
			if (isRecord(value)) columns[propertyId] = parseColumn(value);
		}
	}
	return {
		rowHeight: {
			mode: oneOf(ROW_HEIGHT_MODES, rowHeight.mode) ?? 'default',
			px: clampRowHeight(rowHeight.px),
		},
		pagination: {
			enabled: pagination.enabled !== false,
			position: isControlPosition(pagination.position) ? pagination.position : null,
		},
		columns,
	};
}

function parseColumn(raw: Record<string, unknown>): ColumnLayout {
	const layout: ColumnLayout = {};
	const align = oneOf(HORIZONTAL_ALIGNMENTS, raw.align);
	const valign = oneOf(VERTICAL_ALIGNMENTS, raw.valign);
	const headerAlign = oneOf(HORIZONTAL_ALIGNMENTS, raw.headerAlign);
	const textWrap = oneOf(TEXT_WRAP_MODES, raw.textWrap);
	if (align) layout.align = align;
	if (valign) layout.valign = valign;
	if (headerAlign) layout.headerAlign = headerAlign;
	if (textWrap) layout.textWrap = textWrap;
	if (raw.pillTextWrap === true) layout.pillTextWrap = true;
	return layout;
}

function oneOf<T extends string>(values: readonly T[], value: unknown): T | undefined {
	return values.find((candidate) => candidate === value);
}

export function clampRowHeight(value: unknown): number {
	const number = typeof value === 'number' && Number.isFinite(value) ? Math.round(value) : DEFAULT_FIXED_ROW_HEIGHT;
	return Math.min(MAX_ROW_HEIGHT, Math.max(MIN_ROW_HEIGHT, number));
}

export function setRowHeight(config: NativeViewConfig, mode: RowHeightMode, px?: number): boolean {
	return write(config, (raw) => {
		const previous = isRecord(raw.rowHeight) ? raw.rowHeight : {};
		const next: Record<string, unknown> = { ...previous, mode };
		if (px !== undefined) next.px = clampRowHeight(px);
		if (mode === 'default') {
			delete next.mode;
			delete next.px;
		}
		if (mode === 'fixed' && next.px === undefined) next.px = DEFAULT_FIXED_ROW_HEIGHT;
		if (mode === 'auto') delete next.px;
		assign(raw, 'rowHeight', next);
	});
}

export function setPagination(config: NativeViewConfig, change: Partial<PaginationSettings>): boolean {
	return write(config, (raw) => {
		const next: Record<string, unknown> = { ...(isRecord(raw.pagination) ? raw.pagination : {}) };
		if (change.enabled === true) delete next.enabled;
		if (change.enabled === false) next.enabled = false;
		if (change.position === null) delete next.position;
		else if (change.position) next.position = change.position;
		assign(raw, 'pagination', next);
	});
}

/**
 * Changes some columns at once, in a single save. A value of `undefined` or `false` removes the
 * setting. `keepDefault` names the columns where 'default' must be saved, to override an alignment
 * that Bases Visuals stored elsewhere.
 */
export function setColumnLayouts(
	config: NativeViewConfig,
	propertyIds: Iterable<string>,
	change: ColumnLayout,
	keepDefault: (propertyId: string, key: ColumnLayoutKey) => boolean = () => false,
): boolean {
	return write(config, (raw) => {
		const columns: Record<string, unknown> = { ...(isRecord(raw.columns) ? raw.columns : {}) };
		for (const propertyId of propertyIds) {
			const column: Record<string, unknown> = { ...(isRecord(columns[propertyId]) ? columns[propertyId] : {}) };
			for (const [key, value] of Object.entries(change) as Array<[ColumnLayoutKey, unknown]>) {
				const standard = value === undefined || value === false || value === 'default';
				if (standard && !(value === 'default' && keepDefault(propertyId, key))) delete column[key];
				else column[key] = value;
			}
			assign(columns, propertyId, column);
		}
		assign(raw, 'columns', columns);
	});
}

const COLUMN_KEYS: readonly ColumnLayoutKey[] = ['align', 'valign', 'headerAlign', 'textWrap', 'pillTextWrap'];

/** Removes the layout of the given columns. Fields of a newer version stay. */
export function resetColumnLayouts(config: NativeViewConfig, propertyIds: Iterable<string>): boolean {
	return write(config, (raw) => {
		const columns: Record<string, unknown> = { ...(isRecord(raw.columns) ? raw.columns : {}) };
		for (const propertyId of propertyIds) removeColumnKeys(columns, propertyId);
		assign(raw, 'columns', columns);
	});
}

/** Returns the whole view to the standard: every column's layout and the row height. */
export function resetViewLayout(config: NativeViewConfig): boolean {
	return write(config, (raw) => {
		const columns: Record<string, unknown> = { ...(isRecord(raw.columns) ? raw.columns : {}) };
		for (const propertyId of Object.keys(columns)) removeColumnKeys(columns, propertyId);
		assign(raw, 'columns', columns);
		const rowHeight: Record<string, unknown> = { ...(isRecord(raw.rowHeight) ? raw.rowHeight : {}) };
		delete rowHeight.mode;
		delete rowHeight.px;
		assign(raw, 'rowHeight', rowHeight);
	});
}

function removeColumnKeys(columns: Record<string, unknown>, propertyId: string): void {
	if (!isRecord(columns[propertyId])) return;
	const column = { ...columns[propertyId] };
	for (const key of COLUMN_KEYS) delete column[key];
	assign(columns, propertyId, column);
}

/** Sets a mapping, or removes its key when nothing is left in it. */
function assign(target: Record<string, unknown>, key: string, value: Record<string, unknown>): void {
	if (Object.keys(value).length) target[key] = value;
	else delete target[key];
}

/** Writes a changed copy of the block. Returns false when a newer version owns it. */
function write(config: NativeViewConfig, change: (raw: Record<string, unknown>) => void): boolean {
	if (isNewerViewBlock(config)) return false;
	const stored = config.get(VIEW_KEY);
	const current = isRecord(stored) ? stored : {};
	const next: Record<string, unknown> = { ...current };
	change(next);
	delete next.version;
	const block = Object.keys(next).length ? { version: VIEW_VERSION, ...next } : null;
	if (JSON.stringify(block) === JSON.stringify(isRecord(stored) ? stored : null)) return true;
	config.set(VIEW_KEY, block);
	return true;
}
