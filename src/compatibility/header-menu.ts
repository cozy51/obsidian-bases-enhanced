import { Menu } from 'obsidian';

export interface HeaderMenuContext {
	header: HTMLElement;
	propertyId: string;
}

type Contributor = (menu: Menu, context: HeaderMenuContext) => void;

interface PendingMenu {
	context: HeaderMenuContext;
	point: { x: number; y: number };
	at: number;
	timer: number;
	win: Window;
}

const MENU_WAIT_MS = 500;
const NEAR_POINTER_PX = 80;

/**
 * Adds items to the menu Obsidian opens for a column heading. Obsidian has no event for the menu
 * of every kind of column, so the next menu that opens at the pointer is taken to be it. Adding
 * the items to the menu itself (not to its element) makes them work in the system's own menus too.
 */
export class HeaderMenu {
	private pending: PendingMenu | null = null;
	private uninstall: (() => void) | null = null;

	constructor(private readonly contribute: Contributor) {}

	install(): void {
		if (this.uninstall) return;
		const prototype = Menu.prototype as unknown as Record<string, unknown>;
		const original = prototype.showAtPosition;
		if (typeof original !== 'function') return;
		let active = true;
		const take = (menu: Menu, position: unknown) => {
			if (active) this.take(menu, position);
		};
		const wrapped = function (this: Menu, ...parameters: unknown[]): unknown {
			take(this, parameters[0]);
			return (original as (...values: unknown[]) => unknown).apply(this, parameters);
		};
		prototype.showAtPosition = wrapped;
		this.uninstall = () => {
			active = false;
			// Another plugin may have wrapped it since; then this wrapper stays and only passes through.
			if (prototype.showAtPosition === wrapped) prototype.showAtPosition = original;
		};
	}

	dispose(): void {
		this.clear();
		this.uninstall?.();
		this.uninstall = null;
	}

	/** Call it when a heading is asked for its menu. Opens a menu of its own when none appears. */
	expect(context: HeaderMenuContext, event: MouseEvent): void {
		this.clear();
		const win = context.header.ownerDocument.defaultView ?? window;
		const point = { x: event.clientX, y: event.clientY };
		const pending: PendingMenu = { context, point, at: Date.now(), win, timer: 0 };
		pending.timer = win.setTimeout(() => {
			if (this.pending !== pending) return;
			this.pending = null;
			const menu = new Menu();
			this.contribute(menu, context);
			menu.showAtPosition(point, context.header.ownerDocument);
		}, MENU_WAIT_MS);
		this.pending = pending;
	}

	private take(menu: Menu, position: unknown): void {
		const { pending } = this;
		if (!pending) return;
		const at = position as { x?: unknown; y?: unknown } | null | undefined;
		if (
			typeof at?.x === 'number' && typeof at.y === 'number' &&
			Math.hypot(at.x - pending.point.x, at.y - pending.point.y) > NEAR_POINTER_PX
		) return;
		this.clear();
		this.contribute(menu, pending.context);
	}

	private clear(): void {
		if (this.pending) this.pending.win.clearTimeout(this.pending.timer);
		this.pending = null;
	}
}
