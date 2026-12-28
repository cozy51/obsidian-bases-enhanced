import type { App, WorkspaceLeaf } from 'obsidian';
import type { NativeViewConfig } from './native-table-view';

/**
 * The parts of Obsidian's Bases controller this plugin uses. Obsidian has no public API for them,
 * so every member is optional and checked before it is used.
 */
export interface BaseController {
	viewContainerEl?: HTMLElement;
	viewName?: string;
	view?: BaseControllerView | null;
	query?: { views?: BaseViewConfig[]; file?: { path?: string } | null } | null;
	results?: Map<unknown, BaseEntry>;
	currentFile?: { path?: string } | null;
	newItemMenu?: { button?: { buttonEl?: HTMLElement } };
	getViewConfig?(): BaseViewConfig | undefined;
	requestNotifyView?(): void;
	applySearchQuery?(entries: BaseEntry[], order: unknown): BaseEntry[];
}

export interface BaseEntry {
	file?: { path?: string };
	getValue?(propertyId: string): unknown;
}

export interface BaseViewConfig extends NativeViewConfig {
	name?: string;
	type?: string;
	getLimit?(): number;
	setLimit?(limit: number): void;
	getSort?(): Array<{ property: string; direction: string }>;
	setSortProperty?(propertyId: string, direction: 'ASC' | 'DESC' | 'NONE' | 'TOGGLE'): void;
}

export interface BaseControllerView {
	type?: string;
	data?: BaseViewData;
	scrollEl?: HTMLElement;
	lastScroll?: { top: number; left?: number } | null;
	getCellFromDom?(element: Element): { prop?: string } | null | undefined;
}

export interface BaseViewData {
	config?: BaseViewConfig;
	properties?: string[];
	applyLimit?(entries: BaseEntry[]): void;
}

const LEAF_TYPES = ['bases', 'markdown', 'canvas'] as const;
const FOUND = new WeakMap<HTMLElement, WeakRef<object>>();

/** Every leaf that can hold a Base: a Base file, a note with an embedded Base, or a canvas. */
export function baseLeaves(app: App): WorkspaceLeaf[] {
	return LEAF_TYPES.flatMap((type) => app.workspace.getLeavesOfType(type));
}

export function leafElement(leaf: WorkspaceLeaf): HTMLElement | null {
	const container = (leaf.view as { containerEl?: unknown } | undefined)?.containerEl;
	return isElement(container) ? container : null;
}

/** The controller that owns a `.bases-view` element, or null when this Obsidian version hides it. */
export function findController(app: App, root: HTMLElement): BaseController | null {
	const known = FOUND.get(root)?.deref() as BaseController | undefined;
	if (known?.viewContainerEl === root) return known;
	for (const leaf of baseLeaves(app)) {
		const container = leafElement(leaf);
		if (container && !container.contains(root)) continue;
		const controller = findInComponents(leaf.view, root);
		if (controller) {
			FOUND.set(root, new WeakRef(controller));
			return controller;
		}
	}
	return null;
}

const COMPONENT_KEYS = ['controller', 'currentMode', 'previewMode', 'editMode', 'renderer', 'component', 'canvas', 'child', 'embed'];
const MAX_COMPONENTS = 5000;

/** Walks the component tree below a leaf's view: children, and the fields that hold sub-views. */
function findInComponents(view: unknown, root: HTMLElement): BaseController | null {
	const stack: unknown[] = [view];
	const seen = new Set<object>();
	while (stack.length && seen.size < MAX_COMPONENTS) {
		const component = stack.pop();
		if (typeof component !== 'object' || component === null || seen.has(component)) continue;
		seen.add(component);
		const candidate = component as Record<string, unknown>;
		if (candidate.viewContainerEl === root && typeof candidate.getViewConfig === 'function') {
			return candidate;
		}
		if (Array.isArray(candidate._children)) stack.push(...(candidate._children as unknown[]));
		if (candidate.nodes instanceof Map) stack.push(...(candidate.nodes as Map<unknown, unknown>).values());
		for (const key of COMPONENT_KEYS) stack.push(candidate[key]);
	}
	return null;
}

export function controllerConfig(controller: BaseController | null | undefined): BaseViewConfig | null {
	try {
		return controller?.getViewConfig?.() ?? null;
	} catch {
		return null;
	}
}

function isElement(value: unknown): value is HTMLElement {
	return typeof value === 'object' && value !== null && (value as { nodeType?: unknown }).nodeType === 1;
}
