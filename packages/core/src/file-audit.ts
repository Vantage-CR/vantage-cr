import type {
	ChangedRegion,
	CoverageFile,
	CrEvent,
	LineCoverageState,
	PlanFile,
} from '@vantage-cr/protocol';

/**
 * The file-audit ledger (concept §8, layer 1): a computed, line-level coverage
 * record — untouched / seen / reviewed — for every changed line in the diff.
 *
 * Deliberately separate from the coverage invariant (§8 layer 2 / the CR
 * audit): this layer tracks what the reviewer actually *viewed and reviewed*,
 * not what reached a terminal plan state. So an excluded item's lines stay
 * `untouched` here even though the completeness proof counts them resolved —
 * exclusion is a decision *not* to review, not an act of reviewing.
 *
 * Pure and deterministic: the ledger is a function of (changed regions, plan,
 * events) alone. State only ever advances (untouched < seen < reviewed), and
 * advance is a commutative max, so the result is independent of event order.
 *
 * Assumes unique plan item ids (enforced by `planFileSchema`) — the event
 * lookup keys on them.
 */

const RANK: Record<LineCoverageState, number> = {
	untouched: 0,
	seen: 1,
	reviewed: 2,
};

export function deriveFileAudit(
	changedRegions: readonly ChangedRegion[],
	plan: PlanFile,
	events: readonly CrEvent[],
): CoverageFile {
	// Domain = exactly the diff's changed lines; nothing outside it is ever
	// written, so a view of unchanged code cannot affect the ledger.
	const domain = new Map<string, Map<number, LineCoverageState>>();
	forEachLine(changedRegions, (path, line) => {
		const lines = domain.get(path) ?? new Map<number, LineCoverageState>();
		lines.set(line, 'untouched');
		domain.set(path, lines);
	});

	const itemsById = new Map(plan.items.map((item) => [item.id, item]));
	const advanceItem = (itemId: string, state: LineCoverageState): void => {
		const item = itemsById.get(itemId);
		if (item === undefined) return;
		forEachLine(item.regions, (path, line) => {
			const lines = domain.get(path);
			const current = lines?.get(line);
			if (
				lines !== undefined &&
				current !== undefined &&
				RANK[state] > RANK[current]
			) {
				lines.set(line, state);
			}
		});
	};

	for (const event of events) {
		switch (event.type) {
			case 'item-viewed':
			case 'review-started':
				advanceItem(event.itemId, 'seen');
				break;
			case 'decision':
			case 'carry-forward':
				advanceItem(event.itemId, 'reviewed');
				break;
			// item-excluded and plan-mutated are plan-layer actions with no
			// file-audit effect — see the module doc's two-layer separation.
		}
	}

	return toCoverageFile(domain);
}

/** Visits every individual line covered by `regions`. */
function forEachLine(
	regions: readonly ChangedRegion[],
	visit: (path: string, line: number) => void,
): void {
	for (const region of regions) {
		for (const range of region.ranges) {
			for (let line = range.start; line <= range.end; line += 1) {
				visit(region.path, line);
			}
		}
	}
}

function toCoverageFile(
	domain: ReadonlyMap<string, ReadonlyMap<number, LineCoverageState>>,
): CoverageFile {
	const files = [...domain.entries()]
		.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
		.map(([path, lines]) => ({
			path,
			lines: [...lines.entries()]
				.sort(([a], [b]) => a - b)
				.map(([line, state]) => ({ line, state })),
		}));
	return { version: 1, files };
}
