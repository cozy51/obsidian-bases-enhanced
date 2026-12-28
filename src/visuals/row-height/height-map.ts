/**
 * The heights of a group's rows and where each row starts. Heights that were not measured yet are
 * estimated. Offsets are computed once per change, so looking up a row while scrolling is a binary
 * search even in a large table.
 */
export class HeightMap {
	private offsets: Float64Array = new Float64Array(1);

	constructor(readonly length: number, heightOf: (index: number) => number) {
		this.offsets = new Float64Array(length + 1);
		for (let index = 0; index < length; index += 1) {
			this.offsets[index + 1] = this.top(index) + heightOf(index);
		}
	}

	get total(): number {
		return this.top(this.length);
	}

	/** Where a row starts. The index after the last row gives the end of the group. */
	top(index: number): number {
		return this.offsets[Math.max(0, Math.min(this.length, index))] ?? 0;
	}

	height(index: number): number {
		return this.top(index + 1) - this.top(index);
	}

	/** The row at a position, kept within the group. -1 for an empty group. */
	indexAt(position: number): number {
		if (!this.length) return -1;
		let low = 0;
		let high = this.length - 1;
		while (low < high) {
			const middle = (low + high + 1) >> 1;
			if (this.top(middle) <= position) low = middle;
			else high = middle - 1;
		}
		return low;
	}
}
