import type { ChangedRegion, PlanFile, PlanItem } from '@vantage-cr/protocol';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { checkCoverageInvariant } from './coverage';

function planWith(items: readonly PlanItem[]): PlanFile {
	return {
		version: 1,
		strategy: { grouping: 'by-logical-chunk', sequencing: 'dependency-order' },
		rationale: 'test fixture',
		items: [...items],
	};
}

function item(
	overrides: Partial<PlanItem> & Pick<PlanItem, 'id' | 'regions'>,
): PlanItem {
	return { title: overrides.id, state: 'pending', ...overrides };
}

const regionArb: fc.Arbitrary<ChangedRegion> = fc.record({
	path: fc.constantFrom('a.ts', 'b.ts', 'deep/c.ts'),
	ranges: fc.array(
		fc
			.record({
				start: fc.integer({ min: 1, max: 60 }),
				length: fc.integer({ min: 0, max: 9 }),
			})
			.map(({ start, length }) => ({ start, end: start + length })),
		{ minLength: 1, maxLength: 4 },
	),
});

const regionsArb = fc.array(regionArb, { minLength: 1, maxLength: 6 });

describe('checkCoverageInvariant', () => {
	it('reports an empty diff as complete regardless of plan', () => {
		const report = checkCoverageInvariant([], planWith([]));
		expect(report.isComplete).toBe(true);
		expect(report.unmappedLines).toEqual([]);
		expect(report.unresolvedLines).toEqual([]);
	});

	it('flags changed lines no plan item covers as unmapped', () => {
		const changed: ChangedRegion[] = [
			{ path: 'a.ts', ranges: [{ start: 1, end: 3 }] },
		];
		const plan = planWith([
			item({
				id: 'i1',
				regions: [{ path: 'a.ts', ranges: [{ start: 1, end: 2 }] }],
				state: 'approved',
			}),
		]);
		const report = checkCoverageInvariant(changed, plan);
		expect(report.isComplete).toBe(false);
		expect(report.unmappedLines).toEqual([{ path: 'a.ts', line: 3 }]);
		expect(report.unresolvedLines).toEqual([]);
	});

	it('flags lines mapped only to non-terminal items as unresolved', () => {
		const changed: ChangedRegion[] = [
			{ path: 'a.ts', ranges: [{ start: 5, end: 5 }] },
		];
		const plan = planWith([
			item({
				id: 'i1',
				regions: [{ path: 'a.ts', ranges: [{ start: 5, end: 5 }] }],
				state: 'in-review',
			}),
		]);
		const report = checkCoverageInvariant(changed, plan);
		expect(report.isComplete).toBe(false);
		expect(report.unmappedLines).toEqual([]);
		expect(report.unresolvedLines).toEqual([{ path: 'a.ts', line: 5 }]);
	});

	it('accepts any terminal state (approved, rejected, excluded) as resolution', () => {
		const changed: ChangedRegion[] = [
			{ path: 'a.ts', ranges: [{ start: 1, end: 3 }] },
		];
		const plan = planWith([
			item({
				id: 'i1',
				regions: [{ path: 'a.ts', ranges: [{ start: 1, end: 1 }] }],
				state: 'approved',
			}),
			item({
				id: 'i2',
				regions: [{ path: 'a.ts', ranges: [{ start: 2, end: 2 }] }],
				state: 'rejected',
			}),
			item({
				id: 'i3',
				regions: [{ path: 'a.ts', ranges: [{ start: 3, end: 3 }] }],
				state: 'excluded',
				exclusionReason: 'generated file',
			}),
		]);
		expect(checkCoverageInvariant(changed, plan).isComplete).toBe(true);
	});

	it('property: a terminal plan covering exactly the diff is always complete', () => {
		fc.assert(
			fc.property(regionsArb, (regions) => {
				const plan = planWith([
					item({ id: 'all', regions: [...regions], state: 'approved' }),
				]);
				return checkCoverageInvariant(regions, plan).isComplete;
			}),
		);
	});

	it('property: an empty plan is incomplete for any non-empty diff', () => {
		fc.assert(
			fc.property(regionsArb, (regions) => {
				const report = checkCoverageInvariant(regions, planWith([]));
				return !report.isComplete && report.unmappedLines.length > 0;
			}),
		);
	});

	it('property: gap buckets are disjoint and only ever contain changed lines', () => {
		const stateArb = fc.constantFrom<PlanItem['state']>(
			'pending',
			'in-review',
			'approved',
		);
		fc.assert(
			fc.property(
				regionsArb,
				regionsArb,
				fc.array(stateArb, { maxLength: 6 }),
				(changed, planRegions, states) => {
					const plan = planWith(
						planRegions.map((region, index) =>
							item({
								id: `i${index}`,
								regions: [region],
								state: states[index] ?? 'pending',
							}),
						),
					);
					const report = checkCoverageInvariant(changed, plan);
					const changedLines = lineKeySet(changed);
					const unmapped = report.unmappedLines.map(gapKey);
					const unresolved = new Set(report.unresolvedLines.map(gapKey));
					const disjoint = unmapped.every((key) => !unresolved.has(key));
					const allChanged = [...unmapped, ...unresolved].every((key) =>
						changedLines.has(key),
					);
					return disjoint && allChanged;
				},
			),
		);
	});
});

function gapKey(gap: { path: string; line: number }): string {
	return `${gap.path}:${gap.line}`;
}

function lineKeySet(regions: readonly ChangedRegion[]): Set<string> {
	const keys = new Set<string>();
	for (const region of regions) {
		for (const range of region.ranges) {
			for (let line = range.start; line <= range.end; line += 1) {
				keys.add(gapKey({ path: region.path, line }));
			}
		}
	}
	return keys;
}
