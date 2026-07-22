import type {
	ChangedRegion,
	GroupingStrategy,
	PlanFile,
} from '@vantage-cr/protocol';
import { planFileSchema } from '@vantage-cr/protocol';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { checkCoverageInvariant } from './coverage';
import { buildPlan } from './plan-builder';

function regionLineKeys(regions: readonly ChangedRegion[]): string[] {
	const keys: string[] = [];
	for (const region of regions) {
		for (const range of region.ranges) {
			for (let line = range.start; line <= range.end; line += 1) {
				keys.push(`${region.path}:${line}`);
			}
		}
	}
	return keys;
}

/** All line keys covered by a plan's items, with duplicates preserved. */
function planLineKeys(plan: PlanFile): string[] {
	return plan.items.flatMap((item) => regionLineKeys(item.regions));
}

const regionArb: fc.Arbitrary<ChangedRegion> = fc.record({
	path: fc.constantFrom('a.ts', 'b.ts', 'deep/c.ts'),
	ranges: fc.array(
		fc
			.record({
				start: fc.integer({ min: 1, max: 80 }),
				length: fc.integer({ min: 0, max: 9 }),
			})
			.map(({ start, length }) => ({ start, end: start + length })),
		// minLength 0 so empty-ranges regions are exercised (finding #1 regression).
		{ minLength: 0, maxLength: 4 },
	),
});
const regionsArb = fc.array(regionArb, { minLength: 1, maxLength: 6 });

describe('buildPlan', () => {
	it('by-file: one item per file covering all its changed lines', () => {
		const regions: ChangedRegion[] = [
			{
				path: 'a.ts',
				ranges: [
					{ start: 1, end: 2 },
					{ start: 5, end: 5 },
				],
			},
			{ path: 'b.ts', ranges: [{ start: 3, end: 3 }] },
		];
		const plan = buildPlan({ changedRegions: regions, rationale: 'r' });
		expect(plan.items.map((i) => i.id)).toEqual(['a.ts#0', 'b.ts#0']);
		expect(plan.items[0]?.regions).toEqual([
			{
				path: 'a.ts',
				ranges: [
					{ start: 1, end: 2 },
					{ start: 5, end: 5 },
				],
			},
		]);
		expect(plan.items.every((i) => i.state === 'pending')).toBe(true);
	});

	it('by-logical-chunk: splits a file’s changed lines at injected boundaries', () => {
		const regions: ChangedRegion[] = [
			{ path: 'a.ts', ranges: [{ start: 1, end: 12 }] },
		];
		const plan = buildPlan({
			changedRegions: regions,
			rationale: 'r',
			grouping: 'by-logical-chunk',
			chunkBoundaries: new Map([['a.ts', [5, 10]]]),
		});
		// head (1-4), chunk@5 (5-9), chunk@10 (10-12)
		expect(plan.items.map((i) => i.regions[0]?.ranges)).toEqual([
			[{ start: 1, end: 4 }],
			[{ start: 5, end: 9 }],
			[{ start: 10, end: 12 }],
		]);
		expect(new Set(plan.items.map((i) => i.id)).size).toBe(plan.items.length);
	});

	it('by-function without boundaries falls back to a whole-file item', () => {
		const regions: ChangedRegion[] = [
			{ path: 'a.ts', ranges: [{ start: 1, end: 3 }] },
		];
		const plan = buildPlan({
			changedRegions: regions,
			rationale: 'r',
			grouping: 'by-function',
		});
		expect(plan.items).toHaveLength(1);
		expect(plan.items[0]?.regions[0]?.ranges).toEqual([{ start: 1, end: 3 }]);
	});

	it('an empty diff yields an empty, complete plan', () => {
		const plan = buildPlan({ changedRegions: [], rationale: 'r' });
		expect(plan.items).toEqual([]);
		expect(checkCoverageInvariant([], plan).isComplete).toBe(true);
	});

	it('produces no item for a region with empty ranges (no degenerate part)', () => {
		const regions: ChangedRegion[] = [{ path: 'x.ts', ranges: [] }];
		expect(
			buildPlan({ changedRegions: regions, rationale: 'r' }).items,
		).toEqual([]);
		expect(
			buildPlan({
				changedRegions: regions,
				rationale: 'r',
				grouping: 'by-function',
			}).items,
		).toEqual([]);
	});

	it('throws on an empty region path — a caller contract violation', () => {
		expect(() =>
			buildPlan({
				changedRegions: [{ path: '', ranges: [{ start: 1, end: 1 }] }],
				rationale: 'r',
			}),
		).toThrow();
	});

	it('is deterministic: identical input yields identical output', () => {
		const regions: ChangedRegion[] = [
			{ path: 'b.ts', ranges: [{ start: 2, end: 2 }] },
			{ path: 'a.ts', ranges: [{ start: 1, end: 1 }] },
		];
		const first = buildPlan({ changedRegions: regions, rationale: 'r' });
		const second = buildPlan({ changedRegions: regions, rationale: 'r' });
		expect(first).toEqual(second);
		expect(first.items.map((i) => i.id)).toEqual(['a.ts#0', 'b.ts#0']); // path-sorted
	});

	it('property: built plans map every changed line (zero unmapped), a valid schema, unique ids', () => {
		const boundaryArb = fc.array(fc.integer({ min: 1, max: 80 }), {
			maxLength: 5,
		});
		fc.assert(
			fc.property(
				regionsArb,
				fc.constantFrom<GroupingStrategy>(
					'by-file',
					'by-function',
					'by-logical-chunk',
				),
				boundaryArb,
				(regions, grouping, boundaries) => {
					const plan = buildPlan({
						changedRegions: regions,
						rationale: 'property',
						grouping,
						chunkBoundaries: new Map([
							['a.ts', boundaries],
							['b.ts', boundaries],
							['deep/c.ts', boundaries],
						]),
					});

					// (1) zero unmapped lines — the coverage guarantee.
					const zeroUnmapped =
						checkCoverageInvariant(regions, plan).unmappedLines.length === 0;

					// (2) items partition the diff — no line dropped or double-covered.
					const covered = planLineKeys(plan);
					const expected = new Set(regionLineKeys(regions));
					const noDuplicates = covered.length === new Set(covered).size;
					const exactCover =
						covered.length === expected.size &&
						covered.every((key) => expected.has(key));

					// (3) unique ids, no degenerate empty items, and a schema-valid plan.
					const uniqueIds =
						new Set(plan.items.map((i) => i.id)).size === plan.items.length;
					const noEmptyItems = plan.items.every((item) =>
						item.regions.some((region) => region.ranges.length > 0),
					);
					const schemaOk = planFileSchema.safeParse(plan).success;

					return (
						zeroUnmapped &&
						noDuplicates &&
						exactCover &&
						uniqueIds &&
						noEmptyItems &&
						schemaOk
					);
				},
			),
		);
	});
});
