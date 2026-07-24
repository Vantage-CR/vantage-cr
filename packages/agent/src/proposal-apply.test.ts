import { checkCoverageInvariant } from '@vantage-cr/core';
import type { ChangedRegion } from '@vantage-cr/protocol';
import { describe, expect, it } from 'vitest';
import {
	applyOmitRecommendations,
	applyOrderingProposal,
	planFromProposal,
} from './proposal-apply';

const REGIONS: readonly ChangedRegion[] = [
	{ path: 'auth.ts', ranges: [{ start: 1, end: 5 }] },
	{ path: 'auth.test.ts', ranges: [{ start: 10, end: 12 }] },
	{ path: 'util.ts', ranges: [{ start: 3, end: 3 }] },
];

function proposal(items: { title: string; regionIndexes: number[] }[]) {
	return { rationale: 'grouped for review', items };
}

describe('planFromProposal — coverage by construction', () => {
	it('assembles a complete plan from a valid partition', () => {
		const result = planFromProposal({
			changedRegions: REGIONS,
			proposal: proposal([
				{ title: 'auth', regionIndexes: [0, 1] },
				{ title: 'util', regionIndexes: [2] },
			]),
		});
		expect(result.ok).toBe(true);
		if (!result.ok) return;

		const plan = result.value;
		expect(plan.items.map((item) => item.id)).toEqual(['item#0', 'item#1']);
		expect(plan.items.every((item) => item.state === 'pending')).toBe(true);
		expect(plan.rationale).toBe('grouped for review');
		expect(checkCoverageInvariant(REGIONS, plan).unmappedLines).toEqual([]);
	});

	it('rejects out-of-range, duplicate, and missing region references', () => {
		const cases = [
			{ items: [{ title: 'a', regionIndexes: [0, 1, 3] }], hint: 'range' },
			{
				items: [
					{ title: 'a', regionIndexes: [0, 1] },
					{ title: 'b', regionIndexes: [1, 2] },
				],
				hint: 'more than one item',
			},
			{ items: [{ title: 'a', regionIndexes: [0, 1] }], hint: 'not covered' },
		];
		for (const { items, hint } of cases) {
			const result = planFromProposal({
				changedRegions: REGIONS,
				proposal: proposal(items),
			});
			expect(result.ok).toBe(false);
			if (!result.ok) {
				expect(result.error.code).toBe('invalid-region-refs');
				expect(result.error.message).toContain(hint);
			}
		}
	});

	it('assembled regions are copies — mutating the plan never touches the diff', () => {
		const result = planFromProposal({
			changedRegions: REGIONS,
			proposal: proposal([{ title: 'all', regionIndexes: [0, 1, 2] }]),
		});
		expect(result.ok).toBe(true);
		if (!result.ok) return;
		const range = result.value.items[0]?.regions[0]?.ranges[0];
		if (range !== undefined) range.end = 999;
		expect(REGIONS[0]?.ranges[0]?.end).toBe(5);
	});
});

describe('gate-routed proposal application', () => {
	function assembledPlan() {
		const result = planFromProposal({
			changedRegions: REGIONS,
			proposal: proposal([
				{ title: 'auth', regionIndexes: [0, 1] },
				{ title: 'util', regionIndexes: [2] },
			]),
		});
		if (!result.ok) throw new Error('fixture plan must assemble');
		return result.value;
	}

	it('ordering routes through the reorder mutation and rejects bad permutations', () => {
		const plan = assembledPlan();
		const reordered = applyOrderingProposal(plan, {
			rationale: 'util first',
			orderedItemIds: ['item#1', 'item#0'],
		});
		expect(reordered.ok).toBe(true);
		if (reordered.ok) {
			expect(reordered.value.items.map((item) => item.id)).toEqual([
				'item#1',
				'item#0',
			]);
		}

		const invalid = applyOrderingProposal(plan, {
			rationale: 'drops an item',
			orderedItemIds: ['item#0'],
		});
		expect(invalid).toMatchObject({
			ok: false,
			error: { code: 'invalid-order' },
		});
	});

	it('omit recommendations tag advisorily; an unknown item stops the batch', () => {
		const plan = assembledPlan();
		const tagged = applyOmitRecommendations(plan, {
			recommendations: [{ itemId: 'item#1', reason: 'trivial constant' }],
		});
		expect(tagged.ok).toBe(true);
		if (tagged.ok) {
			expect(tagged.value.items[1]?.omitRecommendation?.reason).toBe(
				'trivial constant',
			);
			// Advisory only: state untouched, coverage identical.
			expect(tagged.value.items[1]?.state).toBe('pending');
		}

		const stopped = applyOmitRecommendations(plan, {
			recommendations: [
				{ itemId: 'item#0', reason: 'r' },
				{ itemId: 'ghost', reason: 'r' },
			],
		});
		expect(stopped).toMatchObject({
			ok: false,
			error: { code: 'unknown-item' },
		});
	});
});
