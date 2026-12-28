import {
	supportsFixedHeight,
	supportsRowLayout,
	type CellIndex,
	type TableInternals,
} from '../../compatibility/native-table-internals';
import { readViewSettings, type RowHeightMode } from '../../settings/view-settings';
import { AutoRowLayout } from './auto-row-layout';

const PATCHED = ['updateVirtualDisplay', 'getRowHeightMult', 'getCellRect', 'getClosestCellIndexWithinGroup'] as const;

interface Binding {
	auto: AutoRowLayout | null;
	/** The automatic layout failed on this table, so it keeps the standard one. */
	failed: boolean;
	restore: () => void;
}

/**
 * Gives tables a fixed or an automatic row height. The change is made on each table's own view
 * object, never on Obsidian's class, and taken back when the feature or the plugin is turned off.
 */
export class RowHeightManager {
	private readonly bindings = new Map<TableInternals, Binding>();

	constructor(
		private readonly isEnabled: () => boolean,
		private readonly prepareRow: (row: HTMLElement) => void,
		/** The column settings of a table are not those its cells were drawn with. */
		private readonly onColumnsChanged: (table: HTMLElement) => void = () => undefined,
	) {}

	/** Whether this version of Obsidian lets the table have rows of different heights. */
	static supportsAuto(view: unknown): boolean {
		return supportsRowLayout(view);
	}

	/** Called for every table that is found; it does nothing for a table it already handles. */
	attach(view: unknown): void {
		this.prune();
		if (!supportsFixedHeight(view) || this.bindings.has(view)) return;
		const binding = this.bind(view);
		this.bindings.set(view, binding);
		if (this.modeOf(view) !== 'default') view.updateVirtualDisplay();
	}

	/** Rows are measured again: something changed how cells look. */
	invalidate(): void {
		this.prune();
		for (const binding of this.bindings.values()) binding.auto?.invalidate();
	}

	/** After a theme or stylesheet change, for which Obsidian redraws the table itself. */
	recover(): void {
		for (const binding of this.bindings.values()) binding.auto?.recover();
	}

	/** Returns every table to Obsidian's own layout. */
	detachAll(): void {
		for (const [view, binding] of [...this.bindings]) this.release(view, binding, true);
	}

	get size(): number {
		return this.bindings.size;
	}

	private prune(): void {
		for (const [view, binding] of [...this.bindings]) {
			if (!view.containerEl.isConnected) this.release(view, binding, false);
		}
	}

	private release(view: TableInternals, binding: Binding, redraw: boolean): void {
		this.bindings.delete(view);
		const changed = binding.auto !== null || this.modeOf(view) !== 'default';
		binding.auto?.dispose();
		binding.auto = null;
		binding.restore();
		if (redraw && changed && view.containerEl.isConnected) view.updateVirtualDisplay();
	}

	private modeOf(view: TableInternals): RowHeightMode {
		return this.isEnabled() ? readViewSettings(view.config).rowHeight.mode : 'default';
	}

	private bind(view: TableInternals): Binding {
		const target = view as unknown as Record<string, unknown>;
		const native = {
			update: view.updateVirtualDisplay.bind(view),
			multiple: view.getRowHeightMult.bind(view),
			cellRect: view.getCellRect?.bind(view),
			closestCell: view.getClosestCellIndexWithinGroup?.bind(view),
		};
		const own = new Map(PATCHED.map((name) => [name, Object.getOwnPropertyDescriptor(view, name)]));
		const patches: Partial<Record<typeof PATCHED[number], unknown>> = {};
		let inNativePass = false;
		let active = true;
		let { columns } = readViewSettings(view.config);
		const binding: Binding = {
			auto: null,
			failed: false,
			restore: () => {
				active = false;
				for (const name of PATCHED) {
					// Another plugin wrapped it since: its wrapper stays, and ours passes through.
					if (!(name in patches) || target[name] !== patches[name]) continue;
					const previous = own.get(name);
					if (previous) Object.defineProperty(view, name, previous);
					else delete target[name];
				}
			},
		};
		const runNative = () => {
			inNativePass = true;
			try {
				native.update();
			} finally {
				inNativePass = false;
			}
		};
		const stopAuto = () => {
			binding.auto?.dispose();
			binding.auto = null;
		};

		patches.updateVirtualDisplay = () => {
			// The settings can also change outside this plugin: in the Base file, in another pane, by sync.
			const current = readViewSettings(view.config).columns;
			if (active && current !== columns) {
				columns = current;
				this.onColumnsChanged(view.containerEl);
			}
			if (!active || this.modeOf(view) !== 'auto' || binding.failed || !supportsRowLayout(view)) {
				stopAuto();
				native.update();
				return;
			}
			binding.auto ??= new AutoRowLayout(view, runNative, this.prepareRow, () => view.containerEl.ownerDocument.defaultView ?? window);
			try {
				binding.auto.update();
			} catch (error) {
				// The table must stay usable whatever a future Obsidian version changes.
				console.error('Bases Enhanced: automatic row height is not available for this table.', error);
				binding.failed = true;
				stopAuto();
				native.update();
			}
		};
		patches.getRowHeightMult = () => {
			if (!active) return native.multiple();
			const { mode, px } = readViewSettings(view.config).rowHeight;
			if (mode === 'fixed' && this.isEnabled()) {
				const base = view.getRowBaseHeight();
				return base > 0 ? px / base : native.multiple();
			}
			if (binding.auto) return inNativePass ? 1 : binding.auto.averageMultiple();
			return native.multiple();
		};
		if (native.cellRect) {
			patches.getCellRect = (index: CellIndex) => {
				const rect = native.cellRect(index);
				return binding.auto ? binding.auto.cellRect(rect, index) : rect;
			};
		}
		if (native.closestCell) {
			patches.getClosestCellIndexWithinGroup = (event: MouseEvent, groupIdx: number) => {
				const index = native.closestCell(event, groupIdx);
				return binding.auto ? binding.auto.closestCell(index, event, groupIdx) : index;
			};
		}
		Object.assign(target, patches);
		return binding;
	}
}
