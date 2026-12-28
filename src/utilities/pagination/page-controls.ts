import { setIcon } from 'obsidian';
import { t } from '../../i18n';
import type { ControlPosition } from '../../settings/enhanced-settings';
import type { Pager } from './pager';

interface Bar {
	element: HTMLElement;
	location: 'top' | 'bottom';
	status: HTMLElement;
	/** First, previous, next, last. */
	buttons: HTMLButtonElement[];
}

/** The page controls above and below a view. */
export class PageControls {
	private bars: Bar[] = [];

	constructor(private readonly root: HTMLElement, private readonly goTo: (page: number) => void) {}

	/** `position` null hides the controls. They are only made when they are first shown. */
	update(pager: Pager, position: ControlPosition | null): void {
		const visible = position !== null && pager.pageSize > 0 && pager.pageCount > 1;
		if (!visible) {
			this.remove();
			return;
		}
		if (!this.bars.length) this.bars = [this.create(pager, 'top'), this.create(pager, 'bottom')];
		const { start, end } = pager.range;
		const text = t('pagination.status', {
			page: pager.page + 1, pages: pager.pageCount, start, end, total: pager.total,
		});
		for (const bar of this.bars) {
			const shown = position === 'both' || position === bar.location;
			this.place(bar, shown);
			if (bar.status.textContent !== text) bar.status.textContent = text;
			bar.buttons.forEach((button, index) => {
				button.disabled = index < 2 ? pager.page <= 0 : pager.page >= pager.pageCount - 1;
			});
		}
	}

	contains(node: Node): boolean {
		return this.bars.some((bar) => bar.element.contains(node));
	}

	remove(): void {
		for (const bar of this.bars) bar.element.remove();
		this.bars = [];
	}

	private place(bar: Bar, shown: boolean): void {
		const parent = this.root.parentElement;
		if (!shown || !parent) {
			bar.element.remove();
			return;
		}
		if (bar.location === 'top') {
			if (bar.element.nextElementSibling !== this.root) parent.insertBefore(bar.element, this.root);
		} else if (bar.element.previousElementSibling !== this.root) {
			parent.insertBefore(bar.element, this.root.nextSibling);
		}
	}

	private create(pager: Pager, location: Bar['location']): Bar {
		const element = this.root.ownerDocument.createElement('nav');
		element.className = `be-pagination mod-${location}`;
		element.setAttribute('aria-label', t('pagination.controls'));
		const button = (icon: string, label: string, target: () => number) => {
			const created = element.createEl('button', {
				cls: 'clickable-icon be-pagination__button',
				attr: { type: 'button', 'aria-label': label },
			});
			setIcon(created, icon);
			created.addEventListener('click', () => this.goTo(target()));
			return created;
		};
		const first = button('chevrons-left', t('pagination.first'), () => 0);
		const previous = button('chevron-left', t('pagination.previous'), () => pager.page - 1);
		const status = element.createSpan('be-pagination__status');
		status.setAttribute('aria-live', 'polite');
		const next = button('chevron-right', t('pagination.next'), () => pager.page + 1);
		const last = button('chevrons-right', t('pagination.last'), () => pager.pageCount - 1);
		return { element, location, status, buttons: [first, previous, next, last] };
	}
}
