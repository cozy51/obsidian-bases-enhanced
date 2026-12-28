/** Which page of a view is shown. The page is clamped whenever the number of results changes. */
export class Pager {
	private current = 0;
	total = 0;
	pageSize = 0;

	get page(): number {
		return this.current;
	}

	get pageCount(): number {
		return this.pageSize > 0 ? Math.max(1, Math.ceil(this.total / this.pageSize)) : 1;
	}

	/** The first and last result on the page, counted from 1. */
	get range(): { start: number; end: number } {
		return {
			start: this.total ? this.current * this.pageSize + 1 : 0,
			end: Math.min(this.total, (this.current + 1) * this.pageSize),
		};
	}

	/** Returns false when the page does not change. */
	goTo(page: number): boolean {
		const next = Math.max(0, Math.min(this.pageCount - 1, page));
		if (next === this.current) return false;
		this.current = next;
		return true;
	}

	reset(): void {
		this.current = 0;
	}

	/** Leaves only the entries of the current page in the list. */
	apply(entries: unknown[], pageSize: number): void {
		if (pageSize !== this.pageSize) this.reset();
		this.pageSize = pageSize;
		this.total = entries.length;
		this.goTo(this.current);
		if (pageSize <= 0) return;
		const start = this.current * pageSize;
		entries.splice(start + pageSize);
		entries.splice(0, start);
	}
}
