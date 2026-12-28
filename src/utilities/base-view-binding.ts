import { Platform, setIcon, type App, type Menu } from 'obsidian';
import {
	controllerConfig,
	findController,
	type BaseController,
	type BaseEntry,
	type BaseViewConfig,
} from '../compatibility/base-controller';
import type { HeaderMenu } from '../compatibility/header-menu';
import type { EnhancedSettingsStore } from '../settings/enhanced-settings';
import { readViewSettings } from '../settings/view-settings';
import { t } from '../i18n';
import { ColumnSearchPopover } from './column-search/column-search-popover';
import { columnValues, filterByColumn } from './column-search/column-values';
import type { NewButtonActions } from './new-button/new-button';
import { PageControls } from './pagination/page-controls';
import { Pager } from './pagination/pager';

const HEADER_SELECTOR = '.bases-thead .bases-td';
const SEARCH_ACTIVE_CLASS = 'be-column-search-active';
const SEARCH_INDICATOR_CLASS = 'be-column-search-indicator';
const BOUND_CLASS = 'be-bound';
const SEARCH_DELAY_MS = 120;
const DRAG_THRESHOLD_PX = 3;
const HOST_SELECTOR = '.bases-embed, .block-language-base, .workspace-leaf-content, .workspace-leaf';

export interface BindingServices {
	app: App;
	store: EnhancedSettingsStore;
	headerMenu: HeaderMenu;
	newButton: NewButtonActions;
}

interface ColumnFilter { propertyId: string; query: string }
interface ViewState { pager: Pager; filter: ColumnFilter | null }

/**
 * Column search, pages and the New button for one Base on screen.
 *
 * It takes part where Obsidian limits the number of results: the entries that do not match the
 * column search are taken out, then all but the current page. Nothing is hidden in the page itself,
 * so tables, cards, lists, groups and summaries all work with the result as usual.
 */
export class BaseViewBinding {
	private controllerValue: BaseController | null = null;
	/** Pages and searches by view name: switching views and back keeps them. */
	private readonly states = new Map<string, ViewState>();
	private readonly controls: PageControls;
	private readonly popover = new ColumnSearchPopover();
	private readonly host: HTMLElement;
	private readonly abort = new AbortController();
	private pointerStart: { x: number; y: number } | null = null;
	private dragged = false;
	private searchTimer = 0;
	private frame = 0;

	constructor(readonly root: HTMLElement, private readonly services: BindingServices) {
		this.controls = new PageControls(root, (page) => this.goToPage(page));
		this.host = root.closest<HTMLElement>(HOST_SELECTOR) ?? root.parentElement ?? root;
		root.classList.add(BOUND_CLASS);
		const { signal } = this.abort;
		const capture = { capture: true, signal };
		root.addEventListener('pointerdown', (event) => this.onPointerDown(event), capture);
		root.addEventListener('click', (event) => this.onHeaderClick(event), capture);
		root.addEventListener('contextmenu', (event) => this.onHeaderContextMenu(event), capture);
		this.host.addEventListener('click', (event) => this.onNewButtonClick(event), capture);
		this.host.addEventListener('contextmenu', (event) => this.onNewButtonMenu(event), capture);
	}

	get controller(): BaseController | null {
		return this.controllerValue ??= findController(this.services.app, this.root);
	}

	get config(): BaseViewConfig | null {
		return controllerConfig(this.controller);
	}

	get pager(): Pager {
		return this.state().pager;
	}

	get filter(): ColumnFilter | null {
		return this.state().filter;
	}

	get paginationEnabled(): boolean {
		return this.services.store.isEnabled('pagination') && readViewSettings(this.config).pagination.enabled;
	}

	/** Changes the sorted result before it is shown. False leaves the limit to Obsidian. */
	applyLimit(entries: BaseEntry[], config: BaseViewConfig): boolean {
		const { pager, filter } = this.state(config);
		if (filter && this.services.store.isEnabled('columnSearch')) filterByColumn(entries, filter.propertyId, filter.query);
		const limit = Number(config.getLimit?.() ?? 0);
		if (!this.paginationEnabled || !(limit > 0)) {
			pager.apply(entries, 0);
			this.scheduleControls();
			return false;
		}
		pager.apply(entries, limit);
		this.scheduleControls();
		return true;
	}

	goToPage(page: number): void {
		const { pager } = this.state();
		if (!pager.goTo(page)) return;
		const view = this.controller?.view;
		const scroller = view?.scrollEl ?? this.root;
		scroller.scrollTop = 0;
		if (view?.lastScroll) view.lastScroll = { ...view.lastScroll, top: 0 };
		this.refresh();
		this.updateControls();
	}

	setFilter(propertyId: string, query: string, immediate: boolean): void {
		const state = this.state();
		state.filter = query.trim() ? { propertyId, query } : null;
		state.pager.reset();
		this.updateIndicators();
		const win = this.root.ownerDocument.defaultView ?? window;
		win.clearTimeout(this.searchTimer);
		if (immediate) this.refresh();
		else this.searchTimer = win.setTimeout(() => this.refresh(), SEARCH_DELAY_MS);
	}

	/** Has Obsidian work the result out again. */
	refresh(): void {
		this.controller?.requestNotifyView?.();
	}

	/** After a plugin setting or a view setting changed. */
	applySettings(): void {
		if (!this.services.store.isEnabled('columnSearch')) {
			this.popover.close();
			for (const state of this.states.values()) state.filter = null;
		}
		this.refresh();
		this.scheduleControls();
	}

	/** Obsidian drew the header again. */
	updateIndicators(): void {
		const active = this.state().filter;
		if (!active && !this.root.querySelector(`.${SEARCH_ACTIVE_CLASS}`)) return;
		for (const header of this.root.querySelectorAll<HTMLElement>(HEADER_SELECTOR)) {
			const matches = active !== null && this.propertyOf(header) === active.propertyId;
			if (header.classList.contains(SEARCH_ACTIVE_CLASS) !== matches) header.classList.toggle(SEARCH_ACTIVE_CLASS, matches);
			const indicator = header.querySelector(`:scope > .${SEARCH_INDICATOR_CLASS}`);
			if (matches && !indicator) {
				const created = header.createSpan(SEARCH_INDICATOR_CLASS);
				created.setAttribute('aria-label', t('search.active'));
				setIcon(created, 'filter');
			} else if (!matches) indicator?.remove();
		}
	}

	dispose(): void {
		const win = this.root.ownerDocument.defaultView ?? window;
		this.abort.abort();
		win.clearTimeout(this.searchTimer);
		win.cancelAnimationFrame(this.frame);
		this.popover.close();
		this.controls.remove();
		for (const state of this.states.values()) state.filter = null;
		this.updateIndicators();
		this.root.classList.remove(BOUND_CLASS);
	}

	addHeaderItems(menu: Menu, header: HTMLElement, propertyId: string): void {
		if (!this.services.store.isEnabled('columnSearch')) return;
		menu.addItem((item) => item
			.setTitle(t('search.menu'))
			.setIcon('search')
			.setSection('action')
			.onClick(() => this.openSearch(header, propertyId)));
		if (this.state().filter?.propertyId === propertyId) {
			menu.addItem((item) => item
				.setTitle(t('search.clear'))
				.setIcon('x')
				.setSection('action')
				.onClick(() => this.setFilter(propertyId, '', true)));
		}
	}

	openSearch(header: HTMLElement, propertyId: string): void {
		const { config, controller } = this;
		const filter = this.state().filter;
		const sort = config?.getSort?.().find((entry) => entry.property === propertyId)?.direction ?? null;
		this.popover.open({
			header,
			name: displayName(config, propertyId),
			query: filter?.propertyId === propertyId ? filter.query : '',
			values: columnValues(this.results(controller, config), propertyId),
			sort,
			onSearch: (query, immediate) => this.setFilter(propertyId, query, immediate),
			onSort: config?.setSortProperty
				? (direction) => config.setSortProperty?.(propertyId, direction)
				: undefined,
		});
	}

	private state(config: BaseViewConfig | null = this.config): ViewState {
		const name = String(config?.name ?? this.controller?.viewName ?? '');
		let state = this.states.get(name);
		if (!state) this.states.set(name, state = { pager: new Pager(), filter: null });
		return state;
	}

	/** The notes of the Base that match Obsidian's own search, before the column search. */
	private results(controller: BaseController | null, config: BaseViewConfig | null): BaseEntry[] {
		if (!(controller?.results instanceof Map)) return [];
		const entries = [...controller.results.values()];
		try {
			return controller.applySearchQuery?.(entries, config?.getOrder?.()) ?? entries;
		} catch {
			return entries;
		}
	}

	private scheduleControls(): void {
		if (this.frame) return;
		const win = this.root.ownerDocument.defaultView ?? window;
		this.frame = win.requestAnimationFrame(() => {
			this.frame = 0;
			if (!this.abort.signal.aborted) this.updateControls();
		});
	}

	private updateControls(): void {
		const position = readViewSettings(this.config).pagination.position ?? this.services.store.settings.controlPosition;
		this.controls.update(this.state().pager, this.paginationEnabled ? position : null);
		this.updateIndicators();
	}

	private propertyOf(header: HTMLElement): string | null {
		const view = this.controller?.view;
		try {
			const property = view?.getCellFromDom?.(header)?.prop;
			if (property) return property;
		} catch {
			// The column's position tells the property instead.
		}
		const index = [...this.root.querySelectorAll(HEADER_SELECTOR)].indexOf(header);
		return view?.data?.properties?.[index] ?? null;
	}

	private headerFrom(event: Event): { header: HTMLElement; propertyId: string } | null {
		const target = event.target as Element | null;
		const header = target?.closest?.<HTMLElement>(HEADER_SELECTOR);
		if (!header || !this.root.contains(header) || target?.closest('.bases-table-header-resizer')) return null;
		const propertyId = this.propertyOf(header);
		return propertyId ? { header, propertyId } : null;
	}

	private onPointerDown(event: PointerEvent): void {
		if (!(event.target as Element | null)?.closest?.(HEADER_SELECTOR)) return;
		this.pointerStart = { x: event.clientX, y: event.clientY };
		this.dragged = false;
		const doc = this.root.ownerDocument;
		const gesture = new AbortController();
		const signal = AbortSignal.any?.([gesture.signal, this.abort.signal]) ?? gesture.signal;
		// Moving a column or its edge also ends in a click, which must not open the search.
		doc.addEventListener('pointermove', (move) => {
			const start = this.pointerStart;
			if (start && Math.hypot(move.clientX - start.x, move.clientY - start.y) > DRAG_THRESHOLD_PX) this.dragged = true;
		}, { capture: true, signal });
		const end = () => {
			this.pointerStart = null;
			gesture.abort();
		};
		for (const type of ['pointerup', 'pointercancel', 'dragend']) doc.addEventListener(type, end, { capture: true, signal });
	}

	private onHeaderClick(event: MouseEvent): void {
		if (event.button !== 0) return;
		const found = this.headerFrom(event);
		if (!found) return;
		if (this.dragged) {
			this.dragged = false;
			return;
		}
		// On a phone or tablet a tap opens the column's menu, the only way to it; the search is in there.
		if (Platform.isMobile) {
			this.services.headerMenu.expect(found, event);
			return;
		}
		if (!this.services.store.isEnabled('columnSearch') || !this.services.store.settings.leftClickColumnSearch) return;
		event.preventDefault();
		event.stopPropagation();
		event.stopImmediatePropagation();
		this.openSearch(found.header, found.propertyId);
	}

	private onHeaderContextMenu(event: MouseEvent): void {
		const found = this.headerFrom(event);
		if (found) this.services.headerMenu.expect(found, event);
	}

	private newButtonFrom(event: Event): HTMLElement | null {
		if (!this.services.store.isEnabled('newButton')) return null;
		const target = event.target as Element | null;
		if (!target?.closest || this.root.contains(target)) return null;
		const known = this.controller?.newItemMenu?.button?.buttonEl;
		if (known) return known.contains(target) ? known : null;
		// Another Base in the same note has its own binding and its own button.
		const item = target.closest<HTMLElement>('.bases-toolbar-new-item-menu');
		return item && item.closest(HOST_SELECTOR) === this.host ? item : null;
	}

	private onNewButtonMenu(event: MouseEvent): void {
		if (!this.newButtonFrom(event)) return;
		event.preventDefault();
		event.stopPropagation();
		event.stopImmediatePropagation();
		this.services.newButton.openMenu(event, this.actionKey());
	}

	private onNewButtonClick(event: MouseEvent): void {
		if (event.button !== 0 || !this.newButtonFrom(event)) return;
		if (!this.services.newButton.run(this.actionKey())) return;
		event.preventDefault();
		event.stopPropagation();
		event.stopImmediatePropagation();
	}

	/** As Bases Utilities names it, so that its assignments keep working after a migration. */
	private actionKey(): string {
		let path = 'base';
		let index = 0;
		this.services.app.workspace.iterateAllLeaves((leaf) => {
			const view = leaf.view as { containerEl?: HTMLElement; file?: { path?: string }; getViewType(): string };
			if (!view.containerEl?.contains(this.root)) return;
			path = view.file?.path ?? view.getViewType();
			index = Math.max(0, [...view.containerEl.querySelectorAll('.bases-view')].indexOf(this.root));
		});
		return `${path}::${String(this.config?.name ?? '') || index}`;
	}
}

function displayName(config: BaseViewConfig | null, propertyId: string): string {
	const name = config?.getDisplayName?.(propertyId);
	return typeof name === 'string' && name ? name : propertyId.replace(/^(?:note|file|formula)\./, '');
}
