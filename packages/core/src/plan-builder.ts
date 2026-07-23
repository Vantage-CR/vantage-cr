import type {
	ChangedRegion,
	GroupingStrategy,
	LineRange,
	PlanFile,
	PlanItem,
	SequencingStrategy,
} from '@vantage-cr/protocol';

/**
 * Builds a complete review plan from a diff's changed regions (concept §5): the
 * items partition the changed lines exactly, so `checkCoverageInvariant`
 * reports zero unmapped lines by construction — the full-coverage-first bias
 * before any omission is considered.
 *
 * The named grouping/sequencing strategy set is a separate concern (issue #9);
 * this builder provides the coverage guarantee, a `by-file` default, and a
 * chunk-split path fed by injected boundaries (code-intel supplies real ones).
 * Output items are in a canonical order (path, then first line); per-strategy
 * ordering is a pure reorder layered on top later.
 */
export const GROUPING_STRATEGIES: readonly GroupingStrategy[] = [
	'by-file',
	'by-function',
	'by-logical-chunk',
];

export type PlanBuildInput = {
	changedRegions: readonly ChangedRegion[];
	/** Rationale distilled from the setup chat before it closed. */
	rationale: string;
	grouping?: GroupingStrategy;
	sequencing?: SequencingStrategy;
	/**
	 * Per-file chunk start lines (ascending), from code-intel. Used only by the
	 * `by-function`/`by-logical-chunk` groupings; absent files fall back to a
	 * whole-file item.
	 */
	chunkBoundaries?: ReadonlyMap<string, readonly number[]>;
};

export function buildPlan(input: PlanBuildInput): PlanFile {
	for (const region of input.changedRegions) {
		if (region.path === '')
			throw new Error('changed region path must be non-empty');
	}

	const grouping = input.grouping ?? 'by-file';
	const sequencing = input.sequencing ?? 'dependency-order';
	const linesByPath = changedLinesByPath(input.changedRegions);

	const items: PlanItem[] = [];
	for (const [path, lines] of [...linesByPath.entries()].sort(([a], [b]) =>
		compareText(a, b),
	)) {
		const clusters =
			grouping === 'by-file'
				? [lines]
				: splitAtBoundaries(lines, input.chunkBoundaries?.get(path));
		// Skip empty clusters so an empty-ranges region never yields a
		// zero-line plan item — keeps by-file consistent with the chunk split.
		clusters
			.filter((clusterLines) => clusterLines.length > 0)
			.forEach((clusterLines, ordinal) => {
				items.push({
					id: `${path}#${ordinal}`,
					title: titleFor(path, clusterLines, grouping),
					regions: [{ path, ranges: compactRanges(clusterLines) }],
					state: 'pending',
				});
			});
	}

	return {
		version: 1,
		strategy: { grouping, sequencing },
		rationale: input.rationale,
		items,
	};
}

/** The diff's changed lines per path, each a sorted, de-duplicated array. */
function changedLinesByPath(
	regions: readonly ChangedRegion[],
): Map<string, number[]> {
	const sets = new Map<string, Set<number>>();
	for (const region of regions) {
		const lines = sets.get(region.path) ?? new Set<number>();
		for (const range of region.ranges) {
			for (let line = range.start; line <= range.end; line += 1)
				lines.add(line);
		}
		sets.set(region.path, lines);
	}
	return new Map(
		[...sets.entries()].map(([path, lines]) => [
			path,
			[...lines].sort((a, b) => a - b),
		]),
	);
}

/**
 * Partitions sorted `lines` into clusters by chunk: a line belongs to the chunk
 * of the greatest boundary <= it; lines before the first boundary form a head
 * cluster. Empty/absent boundaries yield a single whole-file cluster.
 */
function splitAtBoundaries(
	lines: readonly number[],
	boundaries: readonly number[] | undefined,
): number[][] {
	if (boundaries === undefined || boundaries.length === 0) {
		return lines.length === 0 ? [] : [[...lines]];
	}
	const ascending = [...boundaries].sort((a, b) => a - b);
	const byChunk = new Map<number, number[]>();
	for (const line of lines) {
		const key = greatestAtMost(ascending, line);
		const bucket = byChunk.get(key) ?? [];
		bucket.push(line);
		byChunk.set(key, bucket);
	}
	return [...byChunk.entries()]
		.sort(([a], [b]) => a - b)
		.map(([, bucket]) => bucket);
}

/** The greatest value in ascending `values` that is <= `target`, or -1 (head). */
function greatestAtMost(values: readonly number[], target: number): number {
	let result = -1;
	for (const value of values) {
		if (value <= target) result = value;
		else break;
	}
	return result;
}

/** Compacts sorted, unique `lines` into contiguous inclusive ranges. */
function compactRanges(lines: readonly number[]): LineRange[] {
	const ranges: LineRange[] = [];
	for (const line of lines) {
		const last = ranges.at(-1);
		if (last !== undefined && line === last.end + 1) last.end = line;
		else ranges.push({ start: line, end: line });
	}
	return ranges;
}

function titleFor(
	path: string,
	lines: readonly number[],
	grouping: GroupingStrategy,
): string {
	if (grouping === 'by-file' || lines.length === 0) return path;
	const first = lines[0];
	const last = lines[lines.length - 1];
	return first === undefined || last === undefined
		? path
		: `${path} (lines ${first}–${last})`;
}

function compareText(a: string, b: string): number {
	return a < b ? -1 : a > b ? 1 : 0;
}
