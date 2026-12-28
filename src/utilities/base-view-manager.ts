import { Notice, type App, type EventRef, type Menu } from 'obsidian';
import {
	baseLeaves,
	leafElement,
	type BaseEntry,
	type BaseViewConfig,
	type BaseViewData,
} from '../compatibility/base-controller';
import { HeaderMenu, type HeaderMenuContext } from '../compatibility/header-menu';
import type { EnhancedSettingsStore } from '../settings/enhanced-settings';
import { readViewSettings, setPagination } from '../settings/view-settings';
import { t } from '../i18n';
import { BaseViewBinding, type BindingServices } from './base-view-binding';
import { NewButtonActions } from './new-button/new-button';

const VIEW_SELECTOR = '.bases-view';

/** Finds the Bases on screen and connects the search, page and New button features to each. */
export class BaseViewManager {
	private readonly bindings = new Map<HTMLElement, BaseViewBinding>();
	private readonly observers = new Map<HTMLElement, MutationObserver>();
	private readonly newButton: NewButtonActions;
	private readonly headerMenu: HeaderMenu;
	private unpatch: (() => void) | null = null;
	private unsubscribe: (() => void) | null = null;
	private frame = 0;
	private started = false;

	constructor(
		private readonly app: App,
		private readonly store: EnhancedSettingsStore,
		private readonly addHeaderItems: (menu: Menu, root: HTMLElement, propertyId: string) => void = () => undefined,
	) {
		this.newButton = new NewButtonActions(app, store);
		this.headerMenu = new HeaderMenu((menu, context) => this.contributeHeaderItems(menu, context));
	}

	start(registerEvent: (eventRef: EventRef) => void): void {
		if (this.started) return;
		this.started = true;
		this.headerMenu.install();
		registerEvent(this.app.workspace.on('layout-change', () => this.refresh()));
		registerEvent(this.app.workspace.on('active-leaf-change', () => this.refresh()));
		registerEvent(this.app.vault.on('create', (file) => this.newButton.onCreate(file)));
		registerEvent(this.app.vault.on('rename', (file, oldPath) => this.newButton.onRename(file, oldPath)));
		this.unsubscribe = this.store.subscribe(() => {
			for (const binding of this.bindings.values()) binding.applySettings();
		});
		this.refresh();
	}

	stop(): void {
		if (!this.started) return;
		this.started = false;
		this.unsubscribe?.();
		this.unsubscribe = null;
		window.cancelAnimationFrame(this.frame);
		for (const observer of this.observers.values()) observer.disconnect();
		this.observers.clear();
		this.unpatch?.();
		this.unpatch = null;
		const bindings = [...this.bindings.values()];
		this.bindings.clear();
		for (const binding of bindings) {
			binding.dispose();
			binding.refresh();
		}
		this.headerMenu.dispose();
		this.newButton.dispose();
	}

	/** The Base the user is working in: the one with the focus, or the first one visible. */
	current(): BaseViewBinding | null {
		const bindings = [...this.bindings.values()].filter((binding) => binding.root.isConnected);
		const focused = bindings.find((binding) => binding.root.contains(binding.root.ownerDocument.activeElement));
		if (focused) return focused;
		const visible = bindings.filter((binding) => binding.root.isShown());
		return visible.find((binding) => binding.root.closest('.workspace-leaf.mod-active')) ?? visible[0] ?? null;
	}

	forScope(scope: HTMLElement): BaseViewBinding | null {
		return [...this.bindings.values()].find((binding) => scope.contains(binding.root) || binding.root.contains(scope)) ?? null;
	}

	togglePagination(): void {
		const binding = this.current();
		const config = binding?.config;
		if (!binding || !config) {
			new Notice(t('pagination.openBase'));
			return;
		}
		const enabled = !readViewSettings(config).pagination.enabled;
		if (!setPagination(config, { enabled })) {
			new Notice(t('view.newerVersion'));
			return;
		}
		binding.pager.reset();
		binding.applySettings();
		new Notice(enabled ? t('pagination.enabled') : t('pagination.disabled'));
	}

	goToFirstPage(): void {
		const binding = this.current();
		if (binding) binding.goToPage(0);
		else new Notice(t('pagination.openBase'));
	}

	private scheduleRefresh(): void {
		if (this.frame) return;
		this.frame = window.requestAnimationFrame(() => {
			this.frame = 0;
			this.refresh();
		});
	}

	private refresh(): void {
		if (!this.started) return;
		const containers = new Set(baseLeaves(this.app).map(leafElement).filter((element) => element !== null));
		for (const [container, observer] of this.observers) {
			if (containers.has(container)) continue;
			observer.disconnect();
			this.observers.delete(container);
		}
		const roots = new Set<HTMLElement>();
		for (const container of containers) {
			this.observe(container);
			for (const root of container.querySelectorAll<HTMLElement>(VIEW_SELECTOR)) roots.add(root);
		}
		for (const [root, binding] of this.bindings) {
			if (roots.has(root)) continue;
			binding.dispose();
			this.bindings.delete(root);
		}
		for (const root of roots) {
			if (this.bindings.has(root)) continue;
			const binding = new BaseViewBinding(root, this.services());
			this.bindings.set(root, binding);
			// Its first result may have been made before the Base was found.
			if (this.unpatch) binding.refresh();
		}
		this.patchData();
	}

	private services(): BindingServices {
		return { app: this.app, store: this.store, headerMenu: this.headerMenu, newButton: this.newButton };
	}

	/** Watches a pane for Bases that appear or go. Rows drawn while scrolling are passed over quickly. */
	private observe(container: HTMLElement): void {
		if (this.observers.has(container)) return;
		const Observer = container.ownerDocument.defaultView?.MutationObserver ?? MutationObserver;
		const observer = new Observer((mutations) => {
			for (const mutation of mutations) {
				const target = mutation.target as Element;
				const inside = target.closest?.(VIEW_SELECTOR);
				if (inside) {
					// The first content of a view is when its data can be reached; a new header loses its mark.
					if (!this.unpatch) this.scheduleRefresh();
					if (target.closest('.bases-thead')) this.bindings.get(inside as HTMLElement)?.updateIndicators();
					continue;
				}
				if ([...mutation.addedNodes, ...mutation.removedNodes].some(holdsView)) {
					this.scheduleRefresh();
					return;
				}
			}
		});
		observer.observe(container, { childList: true, subtree: true });
		this.observers.set(container, observer);
	}

	/**
	 * Obsidian limits the results in a method of its result object. All result objects share it, so
	 * it is wrapped once, and the wrapper asks the Base the result belongs to.
	 */
	private patchData(): void {
		if (this.unpatch) return;
		for (const binding of this.bindings.values()) {
			const data = binding.controller?.view?.data;
			const prototype = data ? Object.getPrototypeOf(data) as BaseViewData : null;
			// eslint-disable-next-line @typescript-eslint/unbound-method -- The wrapper below calls it with its own `this`.
			const original = prototype?.applyLimit;
			if (!prototype || typeof original !== 'function') continue;
			let active = true;
			const apply = (entries: BaseEntry[], config: BaseViewConfig | undefined): boolean => {
				if (!active || !config || !Array.isArray(entries)) return false;
				const owner = this.bindingFor(config);
				return owner ? owner.applyLimit(entries, config) : false;
			};
			const wrapped = function (this: BaseViewData, entries: BaseEntry[]): void {
				let handled = false;
				try {
					handled = apply(entries, this.config);
				} catch (error) {
					console.error('Bases Enhanced: the results are shown without pages and column search.', error);
				}
				if (!handled) original.call(this, entries);
			};
			prototype.applyLimit = wrapped;
			this.unpatch = () => {
				active = false;
				if (prototype.applyLimit === wrapped) prototype.applyLimit = original;
			};
			for (const each of this.bindings.values()) each.refresh();
			return;
		}
	}

	private bindingFor(config: BaseViewConfig): BaseViewBinding | null {
		for (const binding of this.bindings.values()) if (binding.config === config) return binding;
		return null;
	}

	private contributeHeaderItems(menu: Menu, { header, propertyId }: HeaderMenuContext): void {
		const root = header.closest<HTMLElement>(VIEW_SELECTOR);
		const binding = root ? this.bindings.get(root) : undefined;
		if (!root || !binding) return;
		binding.addHeaderItems(menu, header, propertyId);
		this.addHeaderItems(menu, root, propertyId);
	}
}

function holdsView(node: Node): boolean {
	const element = node as Element;
	return node.nodeType === 1 && (element.matches(VIEW_SELECTOR) || element.querySelector(VIEW_SELECTOR) !== null);
}
