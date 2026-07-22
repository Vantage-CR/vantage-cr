import type {
	ChangedRegion,
	PlanFile,
	PlanItemState,
} from '@vantage-cr/protocol';

/**
 * The coverage invariant (docs/decisions/0007): every changed line must map to
 * a plan item that reaches a terminal state — reviewed+approved,
 * reviewed+rejected, or explicitly-excluded-with-logged-reason. This module is
 * the deterministic completeness proof; nothing here may ever consult a model.
 */

export type CoverageGap = {
	path: string;
	line: number;
};

export type CoverageReport = {
	/** True iff every changed line maps to at least one terminal plan item. */
	isComplete: boolean;
	/** Changed lines not covered by any plan item — a plan-construction defect. */
	unmappedLines: readonly CoverageGap[];
	/** Changed lines mapped only to non-terminal items — review still open. */
	unresolvedLines: readonly CoverageGap[];
};

const TERMINAL_STATES: readonly PlanItemState[] = [
	'approved',
	'rejected',
	'excluded',
];

export function isTerminalState(state: PlanItemState): boolean {
	return TERMINAL_STATES.includes(state);
}

/**
 * Checks the coverage invariant of `plan` against the diff's changed regions.
 * Pure and total: any well-formed input yields a report, never a throw.
 */
export function checkCoverageInvariant(
	changedRegions: readonly ChangedRegion[],
	plan: PlanFile,
): CoverageReport {
	const changedLinesByPath = linesByPath(changedRegions);
	const coveredLinesByPath = linesByPath(
		plan.items.flatMap((item) => item.regions),
	);
	const resolvedLinesByPath = linesByPath(
		plan.items
			.filter((item) => isTerminalState(item.state))
			.flatMap((item) => item.regions),
	);

	const unmappedLines: CoverageGap[] = [];
	const unresolvedLines: CoverageGap[] = [];
	for (const [path, lines] of changedLinesByPath) {
		const covered = coveredLinesByPath.get(path);
		const resolved = resolvedLinesByPath.get(path);
		for (const line of [...lines].sort((a, b) => a - b)) {
			if (covered === undefined || !covered.has(line)) {
				unmappedLines.push({ path, line });
			} else if (resolved === undefined || !resolved.has(line)) {
				unresolvedLines.push({ path, line });
			}
		}
	}

	return {
		isComplete: unmappedLines.length === 0 && unresolvedLines.length === 0,
		unmappedLines,
		unresolvedLines,
	};
}

/** The set of every line covered by any item of `plan`, keyed by path. */
export function coveredLineSets(
	plan: PlanFile,
): ReadonlyMap<string, ReadonlySet<number>> {
	return linesByPath(plan.items.flatMap((item) => item.regions));
}

/** True iff `candidate` covers every line that `reference` covers. */
export function coversAtLeast(
	candidate: ReadonlyMap<string, ReadonlySet<number>>,
	reference: ReadonlyMap<string, ReadonlySet<number>>,
): boolean {
	for (const [path, referenceLines] of reference) {
		const candidateLines = candidate.get(path);
		if (candidateLines === undefined) {
			if (referenceLines.size > 0) return false;
			continue;
		}
		for (const line of referenceLines) {
			if (!candidateLines.has(line)) return false;
		}
	}
	return true;
}

function linesByPath(
	regions: readonly ChangedRegion[],
): Map<string, Set<number>> {
	const result = new Map<string, Set<number>>();
	for (const region of regions) {
		const lines = result.get(region.path) ?? new Set<number>();
		for (const range of region.ranges) {
			for (let line = range.start; line <= range.end; line += 1) {
				lines.add(line);
			}
		}
		result.set(region.path, lines);
	}
	return result;
}
