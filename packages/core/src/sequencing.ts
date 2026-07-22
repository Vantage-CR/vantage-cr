import type {
	GroupingStrategy,
	PlanFile,
	PlanItem,
	SequencingStrategy,
} from '@vantage-cr/protocol';

/**
 * The named grouping/sequencing strategies (concept §7). Grouping is applied at
 * build time (see plan-builder); this module applies a sequencing strategy as a
 * *pure reorder* over a built plan — it only ever permutes the item list, never
 * adds, removes, or mutates an item, so coverage is preserved by construction.
 * These orderings are a loose preference layer: they shape how the map is
 * walked, never what is on it.
 */

export const GROUPING_STRATEGIES: readonly GroupingStrategy[] = [
	'by-file',
	'by-function',
	'by-logical-chunk',
];

export const SEQUENCING_STRATEGIES: readonly SequencingStrategy[] = [
	'types-first',
	'dependency-order',
	'bottom-up',
];

export type SequenceInput = {
	plan: PlanFile;
	sequencing: SequencingStrategy;
	/**
	 * Topological order of file paths (dependees first) from code-intel. Used by
	 * `dependency-order`/`bottom-up`; when absent they fall back to canonical
	 * order.
	 */
	dependencyOrder?: readonly string[];
};

type Decorated = {
	item: PlanItem;
	index: number;
	path: string;
	firstLine: number;
};

/** Reorders a plan's items per the sequencing strategy. Pure. */
export function sequencePlan(input: SequenceInput): PlanFile {
	const items = orderItems(
		input.plan.items,
		input.sequencing,
		input.dependencyOrder,
	);
	return {
		...input.plan,
		strategy: { ...input.plan.strategy, sequencing: input.sequencing },
		items,
	};
}

function orderItems(
	items: readonly PlanItem[],
	sequencing: SequencingStrategy,
	dependencyOrder: readonly string[] | undefined,
): PlanItem[] {
	const decorated = items.map(
		(item, index): Decorated => ({
			item,
			index,
			path: primaryPath(item),
			firstLine: firstLine(item),
		}),
	);

	switch (sequencing) {
		case 'types-first':
			return sortBy(decorated, (a, b) => rankTypes(a.path) - rankTypes(b.path));
		case 'dependency-order':
			return sortByDependency(decorated, dependencyOrder, false);
		case 'bottom-up':
			return sortByDependency(decorated, dependencyOrder, true);
	}
}

function sortByDependency(
	decorated: readonly Decorated[],
	dependencyOrder: readonly string[] | undefined,
	reverse: boolean,
): PlanItem[] {
	if (dependencyOrder === undefined) return sortBy(decorated, () => 0);
	const indexByPath = new Map(
		dependencyOrder.map((path, index) => [path, index]),
	);
	const size = dependencyOrder.length;
	const rank = (path: string): number => {
		const index = indexByPath.get(path);
		if (index === undefined) return Number.POSITIVE_INFINITY; // absent → last
		return reverse ? size - 1 - index : index;
	};
	return sortBy(decorated, (a, b) => compareNumber(rank(a.path), rank(b.path)));
}

/** Sorts by `primary`, then the canonical tiebreak (path, first line, index). */
function sortBy(
	decorated: readonly Decorated[],
	primary: (a: Decorated, b: Decorated) => number,
): PlanItem[] {
	return [...decorated]
		.sort((a, b) => primary(a, b) || canonical(a, b))
		.map((entry) => entry.item);
}

function canonical(a: Decorated, b: Decorated): number {
	return (
		compareText(a.path, b.path) ||
		a.firstLine - b.firstLine ||
		a.index - b.index
	);
}

const TYPES_LIKE =
	/(?:\.d\.ts|(?:^|\/)types\.ts|\.types\.ts|(?:^|\/)schema\.ts|(?:^|\/)types\/)/;

/** 0 for a types-like file (sorted first), 1 otherwise. */
function rankTypes(path: string): number {
	return TYPES_LIKE.test(path) ? 0 : 1;
}

/** The lexicographically smallest path among an item's regions. */
function primaryPath(item: PlanItem): string {
	let smallest: string | undefined;
	for (const region of item.regions) {
		if (smallest === undefined || region.path < smallest)
			smallest = region.path;
	}
	return smallest ?? '';
}

/** The smallest starting line across an item's regions. */
function firstLine(item: PlanItem): number {
	let min = Number.POSITIVE_INFINITY;
	for (const region of item.regions) {
		for (const range of region.ranges) {
			if (range.start < min) min = range.start;
		}
	}
	return min;
}

function compareText(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}

function compareNumber(a: number, b: number): number {
	return a < b ? -1 : a > b ? 1 : 0;
}
