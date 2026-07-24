import type { ChangedRegion, PlanFile, PlanItem } from '@vantage-cr/protocol';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { coveredLineSets, coversAtLeast } from './coverage';
import type { PlanMutation } from './mutation-gate';
import { applyPlanMutation } from './mutation-gate';

function planWith(items: readonly PlanItem[]): PlanFile {
	return {
		version: 1,
		strategy: { grouping: 'by-logical-chunk', sequencing: 'dependency-order' },
		rationale: 'test fixture',
		items: [...items],
	};
}

function item(overrides: Partial<PlanItem> & Pick<PlanItem, 'id'>): PlanItem {
	return {
		title: overrides.id,
		regions: [{ path: `${overrides.id}.ts`, ranges: [{ start: 1, end: 3 }] }],
		state: 'pending',
		...overrides,
	};
}

describe('applyPlanMutation — exclude-item', () => {
	it('rejects excluding an item without an omit-recommendation', () => {
		const plan = planWith([item({ id: 'i1' })]);
		const result = applyPlanMutation(plan, {
			kind: 'exclude-item',
			itemId: 'i1',
			reason: 'noise',
		});
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe('no-omit-recommendation');
	});

	it('excludes a recommended item, keeping its lines covered as terminal', () => {
		const plan = planWith([
			item({ id: 'i1', omitRecommendation: { reason: 'generated lockfile' } }),
		]);
		const result = applyPlanMutation(plan, {
			kind: 'exclude-item',
			itemId: 'i1',
			reason: 'agreed: generated',
		});
		expect(result.ok).toBe(true);
		if (result.ok) {
			const excluded = result.value.items[0];
			expect(excluded?.state).toBe('excluded');
			expect(excluded?.exclusionReason).toBe('agreed: generated');
			expect(
				coversAtLeast(coveredLineSets(result.value), coveredLineSets(plan)),
			).toBe(true);
		}
	});

	it('rejects excluding an already-terminal item', () => {
		const plan = planWith([
			item({
				id: 'i1',
				state: 'approved',
				omitRecommendation: { reason: 'rename only' },
			}),
		]);
		const result = applyPlanMutation(plan, {
			kind: 'exclude-item',
			itemId: 'i1',
			reason: 'r',
		});
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe('already-terminal');
	});

	it('rejects an unknown item id', () => {
		const result = applyPlanMutation(planWith([]), {
			kind: 'exclude-item',
			itemId: 'ghost',
			reason: 'r',
		});
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe('unknown-item');
	});

	it('throws on a blank reason — a caller contract violation', () => {
		const plan = planWith([
			item({ id: 'i1', omitRecommendation: { reason: 'x' } }),
		]);
		expect(() =>
			applyPlanMutation(plan, {
				kind: 'exclude-item',
				itemId: 'i1',
				reason: '  ',
			}),
		).toThrow();
	});
});

describe('applyPlanMutation — merge-items', () => {
	it('merges regions of all merged items into the first', () => {
		const plan = planWith([
			item({ id: 'i1' }),
			item({ id: 'i2' }),
			item({ id: 'i3' }),
		]);
		const result = applyPlanMutation(plan, {
			kind: 'merge-items',
			itemIds: ['i1', 'i3'],
			title: 'merged unit',
		});
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.items.map((planItem) => planItem.id)).toEqual([
				'i1',
				'i2',
			]);
			expect(
				coversAtLeast(coveredLineSets(result.value), coveredLineSets(plan)),
			).toBe(true);
		}
	});

	it('rejects merging terminal items', () => {
		const plan = planWith([
			item({ id: 'i1', state: 'approved' }),
			item({ id: 'i2' }),
		]);
		const result = applyPlanMutation(plan, {
			kind: 'merge-items',
			itemIds: ['i1', 'i2'],
			title: 't',
		});
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe('invalid-merge');
	});
});

describe('applyPlanMutation — reorder', () => {
	it('reorders the walk without touching coverage', () => {
		const plan = planWith([item({ id: 'i1' }), item({ id: 'i2' })]);
		const result = applyPlanMutation(plan, {
			kind: 'reorder',
			orderedItemIds: ['i2', 'i1'],
		});
		expect(result.ok).toBe(true);
		if (result.ok)
			expect(result.value.items.map((planItem) => planItem.id)).toEqual([
				'i2',
				'i1',
			]);
	});

	it('rejects a non-permutation', () => {
		const plan = planWith([item({ id: 'i1' }), item({ id: 'i2' })]);
		const result = applyPlanMutation(plan, {
			kind: 'reorder',
			orderedItemIds: ['i1'],
		});
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe('invalid-order');
	});
});

describe('applyPlanMutation — add-item', () => {
	it('appends the promoted item as pending', () => {
		const plan = planWith([item({ id: 'i1' })]);
		const result = applyPlanMutation(plan, {
			kind: 'add-item',
			item: {
				id: 'helpers.ts#L10-20',
				title: 'formatTotals (helpers.ts)',
				regions: [{ path: 'helpers.ts', ranges: [{ start: 10, end: 20 }] }],
			},
		});
		expect(result.ok).toBe(true);
		if (result.ok) {
			const added = result.value.items.at(-1);
			expect(added).toMatchObject({
				id: 'helpers.ts#L10-20',
				state: 'pending',
			});
			expect(result.value.items).toHaveLength(2);
			expect(plan.items).toHaveLength(1); // input untouched
		}
	});

	it('rejects a duplicate item id', () => {
		const plan = planWith([item({ id: 'i1' })]);
		const result = applyPlanMutation(plan, {
			kind: 'add-item',
			item: {
				id: 'i1',
				title: 'clash',
				regions: [{ path: 'x.ts', ranges: [{ start: 1, end: 1 }] }],
			},
		});
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe('invalid-item');
	});

	const InvalidRegionCases: readonly {
		label: string;
		regions: ChangedRegion[];
	}[] = [
		{ label: 'no regions', regions: [] },
		{ label: 'empty ranges', regions: [{ path: 'x.ts', ranges: [] }] },
		{
			label: 'blank path',
			regions: [{ path: '  ', ranges: [{ start: 1, end: 1 }] }],
		},
		{
			label: 'zero-based range',
			regions: [{ path: 'x.ts', ranges: [{ start: 0, end: 1 }] }],
		},
		{
			label: 'inverted range',
			regions: [{ path: 'x.ts', ranges: [{ start: 5, end: 2 }] }],
		},
		{
			label: 'fractional range',
			regions: [{ path: 'x.ts', ranges: [{ start: 1.5, end: 3 }] }],
		},
	];
	for (const { label, regions } of InvalidRegionCases) {
		it(`rejects invalid regions: ${label}`, () => {
			const plan = planWith([item({ id: 'i1' })]);
			const result = applyPlanMutation(plan, {
				kind: 'add-item',
				item: { id: 'fresh', title: 't', regions },
			});
			expect(result.ok).toBe(false);
			if (!result.ok) expect(result.error.code).toBe('invalid-item');
		});
	}

	it('throws on a blank id or title — caller contract, not domain rejection', () => {
		const plan = planWith([item({ id: 'i1' })]);
		expect(() =>
			applyPlanMutation(plan, {
				kind: 'add-item',
				item: { id: ' ', title: 't', regions: [] },
			}),
		).toThrow('item id is required');
		expect(() =>
			applyPlanMutation(plan, {
				kind: 'add-item',
				item: { id: 'fresh', title: '', regions: [] },
			}),
		).toThrow('item title is required');
	});
});

describe('applyPlanMutation — recommend-omit', () => {
	it('attaches the advisory tag without touching state or coverage', () => {
		const plan = planWith([item({ id: 'i1' }), item({ id: 'i2' })]);
		const result = applyPlanMutation(plan, {
			kind: 'recommend-omit',
			itemId: 'i1',
			reason: 'generated lockfile',
		});
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.items[0]).toMatchObject({
				state: 'pending',
				omitRecommendation: { reason: 'generated lockfile' },
			});
			expect(result.value.items[1]?.omitRecommendation).toBeUndefined();
			expect(
				coversAtLeast(coveredLineSets(result.value), coveredLineSets(plan)),
			).toBe(true);
		}
	});

	it('re-tagging overwrites the advisory reason', () => {
		const plan = planWith([
			item({ id: 'i1', omitRecommendation: { reason: 'old' } }),
		]);
		const result = applyPlanMutation(plan, {
			kind: 'recommend-omit',
			itemId: 'i1',
			reason: 'newer take',
		});
		expect(result.ok).toBe(true);
		if (result.ok) {
			expect(result.value.items[0]?.omitRecommendation?.reason).toBe(
				'newer take',
			);
		}
	});

	it('rejects unknown and terminal items', () => {
		const plan = planWith([item({ id: 'i1', state: 'approved' })]);
		const ghost = applyPlanMutation(plan, {
			kind: 'recommend-omit',
			itemId: 'ghost',
			reason: 'r',
		});
		expect(ghost.ok).toBe(false);
		if (!ghost.ok) expect(ghost.error.code).toBe('unknown-item');

		const terminal = applyPlanMutation(plan, {
			kind: 'recommend-omit',
			itemId: 'i1',
			reason: 'r',
		});
		expect(terminal.ok).toBe(false);
		if (!terminal.ok) expect(terminal.error.code).toBe('already-terminal');
	});

	it('throws on a blank reason — the Zod boundary was bypassed', () => {
		const plan = planWith([item({ id: 'i1' })]);
		expect(() =>
			applyPlanMutation(plan, {
				kind: 'recommend-omit',
				itemId: 'i1',
				reason: ' ',
			}),
		).toThrow('reason is required');
	});

	it('a tagged item becomes excludable through the existing human path', () => {
		const plan = planWith([item({ id: 'i1' })]);
		const tagged = applyPlanMutation(plan, {
			kind: 'recommend-omit',
			itemId: 'i1',
			reason: 'vendored code',
		});
		expect(tagged.ok).toBe(true);
		if (!tagged.ok) return;
		const excluded = applyPlanMutation(tagged.value, {
			kind: 'exclude-item',
			itemId: 'i1',
			reason: 'agreed: vendored',
		});
		expect(excluded.ok).toBe(true);
		if (excluded.ok) expect(excluded.value.items[0]?.state).toBe('excluded');
	});
});

describe('applyPlanMutation — coverage safety property', () => {
	const itemArb: fc.Arbitrary<PlanItem> = fc
		.record({
			id: fc.integer({ min: 0, max: 9 }).map((n) => `i${n}`),
			path: fc.constantFrom('a.ts', 'b.ts'),
			start: fc.integer({ min: 1, max: 40 }),
			length: fc.integer({ min: 0, max: 8 }),
			state: fc.constantFrom<PlanItem['state']>(
				'pending',
				'in-review',
				'approved',
			),
			recommended: fc.boolean(),
		})
		.map(({ id, path, start, length, state, recommended }) =>
			item({
				id,
				regions: [{ path, ranges: [{ start, end: start + length }] }],
				state,
				omitRecommendation: recommended
					? { reason: 'candidate for omission' }
					: undefined,
			}),
		);

	const planArb: fc.Arbitrary<PlanFile> = fc
		.uniqueArray(itemArb, {
			maxLength: 6,
			selector: (candidate) => candidate.id,
		})
		.map(planWith);

	const mutationArb: fc.Arbitrary<PlanMutation> = fc.oneof(
		fc.record({ n: fc.integer({ min: 0, max: 9 }) }).map(
			({ n }): PlanMutation => ({
				kind: 'exclude-item',
				itemId: `i${n}`,
				reason: 'r',
			}),
		),
		fc
			.record({
				a: fc.integer({ min: 0, max: 9 }),
				b: fc.integer({ min: 0, max: 9 }),
			})
			.map(
				({ a, b }): PlanMutation => ({
					kind: 'merge-items',
					itemIds: [`i${a}`, `i${b}`],
					title: 't',
				}),
			),
		fc.array(fc.integer({ min: 0, max: 9 }), { maxLength: 10 }).map(
			(ns): PlanMutation => ({
				kind: 'reorder',
				orderedItemIds: ns.map((n) => `i${n}`),
			}),
		),
		fc.record({ n: fc.integer({ min: 0, max: 9 }) }).map(
			({ n }): PlanMutation => ({
				kind: 'recommend-omit',
				itemId: `i${n}`,
				reason: 'candidate for omission',
			}),
		),
		fc
			.record({
				n: fc.integer({ min: 0, max: 9 }),
				start: fc.integer({ min: 1, max: 40 }),
				len: fc.integer({ min: 0, max: 5 }),
			})
			.map(
				({ n, start, len }): PlanMutation => ({
					kind: 'add-item',
					item: {
						id: `added-${n}`,
						title: `promoted ${n}`,
						regions: [
							{ path: `p${n}.ts`, ranges: [{ start, end: start + len }] },
						],
					},
				}),
			),
	);

	it('no accepted mutation sequence ever shrinks the covered line set', () => {
		fc.assert(
			fc.property(
				planArb,
				fc.array(mutationArb, { maxLength: 12 }),
				(initial, mutations) => {
					const initialCovered = coveredLineSets(initial);
					let plan = initial;
					for (const mutation of mutations) {
						const result = applyPlanMutation(plan, mutation);
						if (result.ok) plan = result.value;
					}
					return coversAtLeast(coveredLineSets(plan), initialCovered);
				},
			),
		);
	});
});
